import { getEventHash } from "nostr-tools";
import {
  confirmGroupBinding,
  groupBindingRequest,
  type GroupAddress,
} from "../../../features/group-agents/binding";
import { requireGroupRole } from "../../../features/group-agents/community";
import { hasEventProof } from "../../../features/relay/events";
import type { RelaySession } from "../../../features/relay/session";

export type GroupEnrollment = Readonly<{
  session: RelaySession;
  owner: GroupAddress;
  community: string;
  name: string;
  signal: AbortSignal;
}>;

type EnrollmentRequest = (
  endpoint: "register-agent" | "attest-agent",
  body: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

export async function enrollGroupAgent(
  input: GroupEnrollment,
  idempotencyKey: string,
  request: EnrollmentRequest,
) {
  const { session, owner, community, name, signal } = input;
  const sign = session.signGroupBinding;
  const viewer = session.viewer;
  if (!sign || !viewer)
    throw new Error("Group agent creation isn't available on this connection.");
  await requireGroupRole(session, owner, signal);
  const url = new URL(community);
  url.protocol = "wss:";
  const registered = await request("register-agent", {
    agent_name: name,
    idempotency_key: idempotencyKey,
    runtime: "AGENT_RUNTIME_KGOOSE",
    owner_group: { community: url.host, group_id: owner.group },
  });
  const pending = registeredAgent(registered);
  const template = groupBindingRequest(owner, url.href, pending);
  signal.throwIfAborted();
  const proof = await sign(template);
  if (
    !hasEventProof(proof) ||
    proof.id !== getEventHash({ ...template, pubkey: viewer })
  )
    throw new Error("The binding request wasn't signed by your Buzz identity.");
  signal.throwIfAborted();
  const attested = await request("attest-agent", {
    agent_pubkey: pending.pubkey,
    community_url: url.href,
    binding_request_json: JSON.stringify(proof),
  });
  return readAttestation(attested, owner, pending.pubkey);
}

function registeredAgent(result: Record<string, unknown>) {
  switch (result.status) {
    case 1:
    case "REGISTER_AGENT_STATUS_UNATTESTED":
      if (
        typeof result.agent_id === "string" &&
        typeof result.agent_pubkey === "string"
      )
        return { id: result.agent_id, pubkey: result.agent_pubkey };
      break;
    case "REGISTER_AGENT_STATUS_NOT_GROUP_MEMBER":
      throw new Error(
        "You need a current group role to create a shared agent.",
      );
    case "REGISTER_AGENT_STATUS_ROSTER_UNAVAILABLE":
      throw new Error("The group roster couldn't be verified. Try again.");
  }
  throw new Error("The provider refused to register this group agent.");
}

function readAttestation(
  attested: Record<string, unknown>,
  owner: GroupAddress,
  pubkey: string,
) {
  const status: "pending" | "active" =
    attested.status === "ATTEST_AGENT_STATUS_BOUND_PENDING_ACTIVATION"
      ? "pending"
      : "active";
  if (
    status === "active" &&
    ![1, "ATTEST_AGENT_STATUS_ACTIVE"].includes(
      attested.status as string | number,
    )
  )
    throw new Error("The provider refused to activate this group agent.");
  return {
    ...confirmGroupBinding(attested.binding_receipt_json, owner, pubkey),
    status,
  };
}
