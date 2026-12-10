const PUBKEY = /^[0-9a-f]{64}$/;

/** A provider's answer to a first agent: this owner and community already
 * have one, `pubkey`'s, from another device. Nothing was made or changed for
 * this request, so the caller adopts that agent instead of making another. */
export class AdoptExistingAgent extends Error {
  constructor(readonly pubkey: string) {
    super("Your agent from another device is already set up.");
    this.name = "AdoptExistingAgent";
  }
}

/** The adoption `reason` is, with a malformed winner's key refused. */
export function adoption(reason: unknown) {
  if (!(reason instanceof AdoptExistingAgent)) return undefined;
  if (!PUBKEY.test(reason.pubkey))
    throw new Error("The provider returned an invalid existing agent");
  return reason;
}

/** A provider no longer has the agent being set up, such as a first agent it
 * expired before its owner finished. */
export class AgentNotFound extends Error {
  constructor(message = "The provider no longer has this agent.") {
    super(message);
    this.name = "AgentNotFound";
  }
}

const PENDING = "buzz.agents.pending-adoption.v1:";
// Beekeeper replays a first agent's request for seven days; the answer is
// the winner's for as long.
const PENDING_WINDOW = 7 * 24 * 60 * 60 * 1000 - 5 * 60 * 1000;

/** What names a creation: the account, the name and the community whose first
 * agent it asked for. */
export type AdoptionScope = readonly [
  target: string,
  subject: string,
  name: string,
  community: string,
];

const pendingKey = (scope: AdoptionScope) =>
  PENDING + JSON.stringify([scope[0], scope[1], scope[2], scope[3]]);

/** Keeps the winner of a creation's lost first-agent request until its
 * adoption completes, so the same name again adopts it and never registers a
 * second agent, in a reopened dialog or after a restart. Whether it was
 * saved is returned. */
export function rememberAdoption(scope: AdoptionScope, pubkey: string) {
  try {
    localStorage.setItem(
      pendingKey(scope),
      JSON.stringify({ pubkey, createdAt: Date.now() }),
    );
    return true;
  } catch {
    return false;
  }
}

/** The winner still waiting to be adopted for this creation. */
export function pendingAdoption(scope: AdoptionScope) {
  const storageKey = pendingKey(scope);
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (
      typeof saved?.pubkey === "string" &&
      PUBKEY.test(saved.pubkey) &&
      Number.isFinite(saved.createdAt) &&
      Date.now() - saved.createdAt < PENDING_WINDOW
    )
      return saved.pubkey as string;
    if (saved) localStorage.removeItem(storageKey);
  } catch {
    // An unreadable record names no winner.
  }
  return undefined;
}

/** Ends the pending adoption of `pubkey`, once it is available here and
 * chosen or opened. */
export function completeAdoption(pubkey: string) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const storageKey = localStorage.key(i);
      if (!storageKey?.startsWith(PENDING)) continue;
      if (
        JSON.parse(localStorage.getItem(storageKey) ?? "null")?.pubkey ===
        pubkey
      )
        localStorage.removeItem(storageKey);
    }
  } catch {
    // A record left behind only repeats an adoption already done.
  }
}
