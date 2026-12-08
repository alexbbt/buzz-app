//! A bounded community admin read using the host's active identity and relay policy.

use super::{evidence, hex_key, origin, relay_info, send_authorized, AuthorizationContext};
use super::{RelayResponse, Result, MAX_BODY};
use crate::{federated_identity::FederatedIdentity, identity::IdentityHost};

async fn read(
    host: &IdentityHost,
    fi: &FederatedIdentity,
    community: &str,
    viewer: &str,
    after: Option<&str>,
) -> Result<Option<RelayResponse>> {
    if !hex_key(viewer) || after.is_some_and(|cursor| !hex_key(cursor)) {
        return Err("Invalid community agent directory request".into());
    }
    let mut url = origin(community)?;
    url.set_path("/buzz/v1/community/agents");
    if let Some(cursor) = after {
        url.query_pairs_mut().append_pair("after", cursor);
    } else {
        let info = relay_info(community).await?;
        if info["buzz_v1"]["version"].as_u64() != Some(1)
            || info["buzz_v1"]["base_path"].as_str() != Some("/buzz/v1")
        {
            return Ok(None);
        }
    }

    if host.viewer().await? != viewer {
        return Err("Community identity changed".into());
    }
    let assertion = evidence(host, Some(fi), &url).await?;
    // A role refusal for this directory says nothing about ordinary community
    // access, so do not send it to the shared relay-refusal observer.
    let result = send_authorized(
        host,
        AuthorizationContext {
            fi: Some(fi),
            assertion: assertion.as_ref(),
            expected_viewer: Some(viewer),
        },
        url,
        "GET",
        None,
        true,
        MAX_BODY,
    )
    .await?;
    if host.viewer().await? != viewer {
        return Err("Community identity changed".into());
    }
    Ok(Some(result))
}

#[tauri::command]
pub(crate) async fn relay_community_agents(
    host: tauri::State<'_, IdentityHost>,
    fi: tauri::State<'_, FederatedIdentity>,
    community: String,
    viewer: String,
    after: Option<String>,
) -> Result<Option<RelayResponse>> {
    read(
        host.inner(),
        fi.inner(),
        &community,
        &viewer,
        after.as_deref(),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::federated_identity::testing::{community, reply};
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    use serde_json::json;

    #[test]
    fn directory_ipc_is_available_only_to_the_main_webview() {
        use tauri::test::{get_ipc_response, mock_builder, INVOKE_KEY};

        let app = mock_builder()
            .manage(IdentityHost::fixture())
            .manage(FederatedIdentity::new().unwrap())
            .invoke_handler(crate::commands())
            .build(crate::app_context())
            .unwrap();
        let refusal = |label| {
            let view = tauri::WebviewWindowBuilder::new(&app, label, Default::default())
                .build()
                .unwrap();
            get_ipc_response(
                &view,
                tauri::webview::InvokeRequest {
                    cmd: "relay_community_agents".into(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    url: view.url().unwrap(),
                    body: tauri::ipc::InvokeBody::Json(json!({
                        "community": "https://relay.example", "viewer": "invalid"
                    })),
                    headers: Default::default(),
                    invoke_key: INVOKE_KEY.into(),
                },
            )
            .unwrap_err()
            .to_string()
        };

        assert!(refusal("main").contains("Invalid community agent directory request"));
        let denied = refusal("huddle");
        assert!(denied.contains("not allowed"), "{denied}");
    }

    #[tokio::test]
    async fn directory_uses_advertised_capability_and_signs_the_exact_scoped_url() {
        let community = community(true).await;
        let viewer = community.host.viewer().await.unwrap();
        let other_viewer = "34".repeat(32);
        let address = community.origin.as_str();
        let cursor = "ab".repeat(32);
        let server = community.serve(vec![
            reply("200 OK", "{}"),
            reply(
                "200 OK",
                r#"{"buzz_v1":{"version":1,"base_path":"/buzz/v1"}}"#,
            ),
            reply("200 OK", r#"{"agents":[],"next_cursor":null}"#),
            reply("403 Forbidden", "authorization denied\n"),
        ]);
        let read_as = |viewer, after| read(&community.host, &community.fi, address, viewer, after);
        assert!(read_as(&viewer, None).await.unwrap().is_none());
        assert_eq!(read_as(&viewer, None).await.unwrap().unwrap().status, 200);
        assert!(read_as(&other_viewer, Some(&cursor)).await.is_err());
        assert!(read_as(&viewer, Some("key&unsafe")).await.is_err());
        assert_eq!(
            read_as(&viewer, Some(&cursor))
                .await
                .unwrap()
                .unwrap()
                .status,
            403
        );

        let heads = server.heads().await;
        assert!(heads[..2].iter().all(|head| head.starts_with("GET / ")));
        let with_cursor = format!("/buzz/v1/community/agents?after={cursor}");
        let mut event_ids = Vec::new();
        for (head, path) in heads[2..]
            .iter()
            .zip(["/buzz/v1/community/agents", &with_cursor])
        {
            assert!(head.starts_with(&format!("GET {path} ")), "{head}");
            community.assert_carried(head);
            let encoded = head
                .lines()
                .find_map(|line| line.strip_prefix("authorization: Nostr "))
                .expect("directory read needs a signed proof");
            let event: serde_json::Value =
                serde_json::from_slice(&STANDARD.decode(encoded).unwrap()).unwrap();
            super::super::verify_signature(&event).unwrap();
            assert_eq!(event["pubkey"], viewer);
            assert_eq!(
                event["tags"][0],
                json!(["u", community.origin.join(path).unwrap().as_str()])
            );
            assert_eq!(event["tags"][1], json!(["method", "GET"]));
            event_ids.push(event["id"].clone());
        }
        assert_ne!(event_ids[0], event_ids[1]);
    }
}
