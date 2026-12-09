import { useEffect } from "react";
import type { RemoteAgentType } from "../../features/agents/service";
import type { RelaySession } from "../../features/relay/session";
import { chooseDefaultAgent } from "../../features/solo/default-agent";
import { readView, writeView } from "../../shared/view-state";

export type OwnerWelcome = NonNullable<RemoteAgentType["welcome"]>;

/** How long a provider's welcome call may take before it is given up on. */
export const WELCOME_TIMEOUT_MS = 10_000;

const receiptKey = (agent: string) => `bestie-owner-welcome.v1:${agent}`;
const attempted = new Set<string>();

/** Refreshes the account's agents, then says whether `agent` is selectable. */
export async function selectableAfterRefresh(
  session: RelaySession,
  agent: string,
) {
  await session.agentChoices.refresh(true, { fresh: true });
  return session.agentChoices
    .snapshot()
    .selectable.some((choice) => choice.pubkey === agent);
}

/** Once the first hosted agent's verified DM `channel` is open, asks its
 * provider to greet the owner there until the provider confirms a claim for
 * this agent and DM on this device; a failure is retried on a later visit. If another device already claimed the welcome for
 * another agent, that agent becomes Bestie instead. */
export function useOwnerWelcome({
  session,
  scope,
  community,
  agent,
  channel,
  welcome,
}: {
  session: RelaySession;
  scope: string;
  community: string | undefined;
  agent: string;
  /** The verified DM of a first agent; undefined while there is none. */
  channel: string | undefined;
  welcome: OwnerWelcome | undefined;
}) {
  useEffect(() => {
    if (!welcome || !channel || !community) return;
    const id = JSON.stringify([scope, agent, channel]);
    if (
      attempted.has(id) ||
      readView(scope, receiptKey(agent), null) === channel
    )
      return;
    attempted.add(id);
    void (async () => {
      const claim = await welcome.enqueue({
        pubkey: agent,
        community,
        channel,
        signal: AbortSignal.timeout(WELCOME_TIMEOUT_MS),
      });
      // The provider keeps one claim per owner and community, so a failed
      // call is safe to repeat on a later visit; only a stored claim ends it.
      writeView(scope, receiptKey(agent), channel);
      if (
        claim.agent !== agent &&
        (await selectableAfterRefresh(session, claim.agent))
      )
        await chooseDefaultAgent(session, scope, claim.agent);
    })().catch(() => attempted.delete(id));
  }, [session, scope, community, agent, channel, welcome]);
}
