import { useEffect } from "react";
import type { RemoteAgentType } from "../../features/agents/service";
import type { RelaySession } from "../../features/relay/session";
import { adoption } from "../../features/agents/adopt-existing-agent";
import { followProviderName } from "../../features/agents/provider-name";
import { wssOrigin } from "../../features/communities/destination";
import {
  chooseDefaultAgent,
  savedAgentStore,
} from "../../features/solo/default-agent";
import { bestieChat, rememberWelcomedChat, welcomedChat } from "./chat";
import {
  bestieKept,
  canKeepBestie,
  forgetFirstAgent,
  keepBestie,
  releaseBestie,
  rememberFirstAgent,
  welcomeStart,
  greetsFirstAgent,
  recordWelcomeStart,
} from "./FirstAgentWelcome";

export type OwnerWelcome = NonNullable<RemoteAgentType["welcome"]>;

/** How long a provider's welcome call may take before it is given up on. */
export const WELCOME_TIMEOUT_MS = 10_000;

const REFRESH_ATTEMPTS = 3;
const REFRESH_DELAY_MS = 1_000;
const attempted = new Set<string>();

/** Whether `agent` is selectable after a fresh read of the account's agents,
 * reading again a few times after a short delay: an agent another device just
 * made may take a moment to appear. */
export async function selectableAfterRefresh(
  session: RelaySession,
  agent: string,
) {
  for (let attempt = 1; ; attempt++) {
    await session.agentChoices.refresh(true, { fresh: true });
    if (
      session.agentChoices
        .snapshot()
        .selectable.some((choice) => choice.pubkey === agent)
    )
      return true;
    if (attempt === REFRESH_ATTEMPTS) return false;
    await new Promise((resolve) => setTimeout(resolve, REFRESH_DELAY_MS));
  }
}

/** Holds the saved Bestie, `agent` or else the current one: the check says
 * whether it is still that one with no choice or removal made here since, so
 * an automatic choice may replace it. */
export function holdBestie(
  session: RelaySession,
  scope: string,
  agent = savedAgentStore(session, scope).snapshot(),
) {
  const bestie = savedAgentStore(session, scope);
  const revision = bestie.revision();
  return () =>
    bestie.snapshot() === agent &&
    bestie.revision() === revision &&
    !bestie.saving();
}

/** Records where the welcome of `agent`, just made the Bestie, starts, once
 * the account has saved it. A choice made after that is then known to be the
 * owner's, however its protection fares. A welcome with no start recorded
 * keeps the Bestie it finds, as no choice can be ruled out. */
export async function startWelcome(
  session: RelaySession,
  scope: string,
  agent: string,
) {
  const version = session.mainAgent?.version;
  if (!version || !greetsFirstAgent(scope, agent)) return;
  try {
    recordWelcomeStart(scope, agent, (await version()) ?? 0);
  } catch {
    // Left unrecorded, the welcome keeps whatever Bestie it finds.
  }
}

/** Once the first hosted agent's verified DM `channel` is open, asks its
 * provider to greet the owner there, whichever DM Bestie shows meanwhile, until
 * this device has converged (the greeted DM saved, which later visits then
 * leave alone): the
 * claim names this agent in a DM verified here, which Bestie then shows, or
 * names another agent, or the provider names the owner's first agent from
 * another device, and that agent is saved as Bestie instead. A failure, or a
 * claimed agent or DM not yet available, is retried on a later visit. */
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
    if (attempted.has(id) || welcomedChat(scope, agent) !== undefined) return;
    attempted.add(id);
    // A greeting can arrive even when its answer is lost, and rename it.
    followProviderName(scope, agent);
    const unchanged = holdBestie(session, scope, agent);
    // A choice made while this welcome is pending is recorded as it happens,
    // before the request, the winner's adoption or the inventory read can
    // fail, so a later visit never takes that choice for its own baseline.
    const store = savedAgentStore(session, scope);
    let settled = false;
    const protect = () => {
      if (!settled && !unchanged()) keepBestie(scope, agent, channel);
    };
    const stop = store.subscribe(protect);
    void (async () => {
      const { claimed, claimedChat, unclaimed } = await welcome
        .enqueue({
          pubkey: agent,
          community: wssOrigin(community),
          channel,
          signal: AbortSignal.timeout(WELCOME_TIMEOUT_MS),
        })
        .then(
          (claim) => ({
            claimed: claim.agent,
            claimedChat: claim.channel,
            unclaimed: false,
          }),
          (reason: unknown) => {
            const adopted = adoption(reason);
            if (!adopted) throw reason;
            return {
              claimed: adopted.pubkey,
              claimedChat: undefined,
              unclaimed: true,
            };
          },
        );
      // Done once this device converged on the claimed DM or first agent.
      // Otherwise a later visit asks again: the provider keeps one claim, so
      // repeating is safe.
      if (claimed === agent) {
        const greeted = claimedChat ?? channel;
        if (
          greeted !== channel &&
          bestieChat(
            session.channels.list().channels,
            session.viewer,
            agent,
            greeted,
          )?.id !== greeted
        )
          throw new Error("The greeted DM isn't available here yet.");
        if (!rememberWelcomedChat(scope, agent, greeted))
          throw new Error("The greeted DM couldn't be saved.");
        settled = true;
        releaseBestie(scope, agent);
        return;
      }
      followProviderName(scope, claimed);
      if (!(await selectableAfterRefresh(session, claimed)))
        throw new Error("The claimed agent isn't available yet.");
      // A Bestie chosen or removed meanwhile is newer, and stays, on this
      // visit and every later one, until this welcome settles.
      const version = session.mainAgent?.version;
      const start = welcomeStart(scope, agent);
      const kept =
        bestieKept(scope, agent) ||
        !unchanged() ||
        (!!version &&
          (start === undefined || ((await version()) ?? 0) > start));
      if (
        kept ? !keepBestie(scope, agent, channel) : !canKeepBestie(scope, agent)
      )
        throw new Error("The Bestie's choice couldn't be saved.");
      // Not greeted yet, so its own DM asks for the greeting.
      if (unclaimed) rememberFirstAgent(scope, claimed);
      if (claimedChat && !rememberWelcomedChat(scope, claimed, claimedChat))
        throw new Error("The greeted DM couldn't be saved.");
      settled = true;
      if (!kept) {
        await chooseDefaultAgent(session, scope, claimed);
        if (unclaimed) void startWelcome(session, scope, claimed);
      }
      forgetFirstAgent(scope, agent);
    })()
      .catch(() => attempted.delete(id))
      .finally(() => {
        protect();
        stop();
      });
  }, [session, scope, community, agent, channel, welcome]);
}
