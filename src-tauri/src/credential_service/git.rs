//! One repo and one smart-HTTP service per derived credential.
use super::{digest, new_token, unix_now, Bound, CredentialService, Failure};
use crate::identity::EventTemplate;
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value};
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::sync::{Mutex, OnceLock, PoisonError};
use std::time::Duration;
use tokio::time::Instant;
use zeroize::Zeroizing;

pub(super) const SCOPE: &str = "git_scope";
pub(super) const AUTH: &str = "git_http_auth";
pub(super) const TOKEN_PREFIX: &str = "git_";
const LIFETIME: Duration = Duration::from_secs(10 * 60);
const MAX_LIVE_SCOPES: usize = 1024;
// The carrier requests evidence just before dispatching each Git HTTP request.
const DISPATCH_MARGIN: Duration = Duration::from_secs(5);
const HTTP_AUTH: u16 = 27235;
const TRACE_FILE: &str = "BUZZ_GIT_PROVIDER_TRACE";

#[derive(Clone)]
pub(super) struct Scope {
    pub(super) parent: [u8; 32],
    repo: String,
    service: String,
    expires: Instant,
}

impl Scope {
    pub(super) fn current(&self) -> Result<(), Failure> {
        if self.expires <= Instant::now() {
            return Err(Failure::revoked());
        }
        Ok(())
    }

    pub(super) fn proof<'a>(&self, params: &'a [String]) -> Result<Proof<'a>, Failure> {
        let [method, url] = params else {
            return Err(Failure::new(
                "invalid_request",
                "Expected method and Git URL",
            ));
        };
        let suffix = url
            .strip_prefix(&self.repo)
            .map(|suffix| suffix.strip_prefix(".git").unwrap_or(suffix));
        let expected = match method.as_str() {
            "GET" => format!("/info/refs?service={}", self.service),
            "POST" => format!("/{}", self.service),
            _ => return Err(outside_scope()),
        };
        if suffix != Some(expected.as_str()) {
            return Err(outside_scope());
        }
        Ok(Proof { method, url })
    }
}

fn outside_scope() -> Failure {
    Failure::new("denied", "Request is outside this Git scope")
}

pub(super) struct Proof<'a> {
    method: &'a str,
    url: &'a str,
}

impl Proof<'_> {
    fn tags(&self) -> Vec<Vec<String>> {
        vec![
            vec!["u".into(), self.url.into()],
            vec!["method".into(), self.method.into()],
            // Two requests to the same RPC in one second still get distinct proofs.
            vec!["nonce".into(), uuid::Uuid::new_v4().to_string()],
        ]
    }
}

impl CredentialService {
    pub(super) fn issue_git_scope(
        &self,
        parent: [u8; 32],
        relay: &str,
        params: &[String],
    ) -> Result<String, Failure> {
        let [repository, service] = params else {
            return Err(Failure::new(
                "invalid_request",
                "Expected a Git repository URL and service",
            ));
        };
        if !matches!(service.as_str(), "git-upload-pack" | "git-receive-pack") {
            return Err(Failure::new("invalid_request", "Unknown Git service"));
        }
        let community = relay.replacen("wss://", "https://", 1);
        let repo = crate::relay::git_repository(&community, repository)
            .map_err(|error| Failure::new("denied", &error))?;
        let repo = repo.as_str().strip_suffix(".git").unwrap_or(repo.as_str());
        if repo.ends_with(".git") {
            return Err(Failure::new("denied", "Invalid Git repository name"));
        }
        let url =
            self.0.endpoint.get().ok_or_else(|| {
                Failure::unavailable("Git credential service is unavailable".into())
            })?;
        let token = Zeroizing::new(format!(
            "{TOKEN_PREFIX}{}",
            new_token().map_err(Failure::unavailable)?.as_str()
        ));
        let now = Instant::now();
        let mut scopes = self
            .0
            .git_scopes
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        scopes.retain(|_, scope| scope.expires > now);
        if scopes.len() >= MAX_LIVE_SCOPES {
            return Err(Failure::unavailable(
                "Too many active Git credentials".into(),
            ));
        }
        scopes.insert(
            digest(&token),
            Scope {
                parent,
                repo: repo.into(),
                service: service.clone(),
                expires: now + LIFETIME,
            },
        );
        Ok(json!({ "url": url, "token": token.as_str(), "repo_url": repo }).to_string())
    }

    pub(super) fn git_scope(&self, token: &[u8; 32]) -> Result<Scope, Failure> {
        let scope = self
            .0
            .git_scopes
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(token)
            .cloned()
            .ok_or_else(Failure::revoked)?;
        scope.current()?;
        Ok(scope)
    }

    pub(super) async fn agent_git_proof(
        &self,
        caller: &Bound,
        proof: Proof<'_>,
    ) -> Result<Headers, Failure> {
        let (agent, key, admission) = self
            .0
            .agents
            .signer_at(
                caller.pubkey.clone(),
                caller.relay.clone(),
                caller.incarnation,
                DISPATCH_MARGIN,
            )
            .await
            .map_err(Failure::unavailable)?;
        let mut tags = proof.tags();
        let auth = serde_json::from_str::<Vec<String>>(&agent.auth)
            .map_err(|_| Failure::unavailable("Invalid owner authorization".into()))?;
        tags.push(auth);
        let signed = agent
            .sign_built(&key, HTTP_AUTH, String::new(), tags, unix_now()?)
            .map_err(Failure::unavailable)?;
        admission.dispatch().map_err(Failure::unavailable)?;
        self.provider_headers(&caller.relay, &caller.pubkey, signed, admission.header())
    }

    pub(super) async fn owner_git_proof(
        &self,
        relay: &str,
        pubkey: &str,
        proof: Proof<'_>,
    ) -> Result<Headers, Failure> {
        let identity = &self.0.identity;
        let session = &self.0.session;
        let relay_url = url::Url::parse(relay)
            .map_err(|_| Failure::unavailable("Invalid paired relay".into()))?;
        let admission = session
            .assertion_for_relay(identity, &relay_url)
            .await
            .map_err(Failure::unavailable)?;
        let signed = identity
            .sign(EventTemplate {
                kind: HTTP_AUTH,
                created_at: unix_now()?,
                content: String::new(),
                tags: proof.tags(),
            })
            .await
            .map_err(Failure::unavailable)?;
        session
            .admit_authorization(identity, &admission)
            .await
            .map_err(Failure::unavailable)?;
        self.provider_headers(relay, pubkey, signed, admission.header())
    }

    fn provider_headers(
        &self,
        relay: &str,
        pubkey: &str,
        signed: Value,
        assertion: Option<&str>,
    ) -> Result<Headers, Failure> {
        if assertion.is_none() {
            let server = self
                .0
                .session
                .server_for(relay)
                .map_err(Failure::unavailable)?;
            let configured = server
                .config()
                .map(|config| config.matches_relay(relay))
                .transpose()
                .map_err(Failure::unavailable)?
                .unwrap_or(false);
            if configured {
                return Err(Failure::unavailable(
                    "Git sign-in requires federated identity evidence".into(),
                ));
            }
        }
        signed_headers(pubkey, signed, assertion)
    }
}

pub(super) struct Headers {
    pub(super) event_id: String,
    authorization: String,
    federated_identity: String,
}

impl Headers {
    pub(super) fn encode(self) -> String {
        json!({
            "authorization": self.authorization,
            "federated_identity": self.federated_identity,
        })
        .to_string()
    }
}

fn signed_headers(pubkey: &str, event: Value, assertion: Option<&str>) -> Result<Headers, Failure> {
    if event["pubkey"].as_str() != Some(pubkey) {
        return Err(Failure::revoked());
    }
    let id = event["id"]
        .as_str()
        .ok_or_else(|| Failure::unavailable("Missing Git proof ID".into()))?;
    Ok(Headers {
        event_id: id.into(),
        authorization: format!("Nostr {}", STANDARD.encode(event.to_string())),
        federated_identity: assertion.unwrap_or_default().into(),
    })
}

/// Optional conformance capture. Its destination is fixed by the app's
/// launcher, and creating a new private file avoids mixing separate runs.
#[derive(Default)]
pub(super) struct Trace(OnceLock<Result<Option<Mutex<File>>, std::io::Error>>);

impl Trace {
    pub(super) fn record(&self, scope: &Scope, event_id: &str) -> Result<(), Failure> {
        let failed =
            || Failure::unavailable("Could not write Git provider conformance trace".into());
        let file = self
            .0
            .get_or_init(|| {
                std::env::var_os(TRACE_FILE)
                    .filter(|path| !path.is_empty())
                    .map(|path| trace_file(Path::new(&path)))
                    .transpose()
            })
            .as_ref()
            .map_err(|_| failed())?;
        if let Some(file) = file {
            let record = json!({
                "action": "issued",
                "event_id": event_id,
                "scope_repo": scope.repo,
                "scope_op": scope.service,
            });
            let mut file = file.lock().map_err(|_| failed())?;
            writeln!(file, "{record}").map_err(|_| failed())?;
        }
        Ok(())
    }

    #[cfg(all(test, not(windows)))]
    pub(super) fn capture(&self, path: &Path) {
        self.0.set(Ok(Some(trace_file(path).unwrap()))).unwrap();
    }
}

fn trace_file(path: &Path) -> std::io::Result<Mutex<File>> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path).map(Mutex::new)
}
