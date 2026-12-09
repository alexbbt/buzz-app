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
