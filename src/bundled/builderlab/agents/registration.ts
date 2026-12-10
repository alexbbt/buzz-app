const PREFIX = "buzz.builderlab.registration.v1:";
// Beekeeper guarantees registration replay for seven days. Leave a margin.
const RETRY_WINDOW = 7 * 24 * 60 * 60 * 1000 - 5 * 60 * 1000;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A replay sends the picture it was first sent with; Beekeeper refuses a
 * different one. `createdAt` is absent from intents saved by older builds. */
export type RegistrationIntent = Readonly<{
  storageKey: string;
  key: string;
  picture?: string;
  createdAt?: number;
}>;

const scopeKey = (target: string, subject: string, name: string) =>
  JSON.stringify([target, subject, name]);

function savedIntent(storageKey: string): RegistrationIntent | undefined {
  let saved: { key: string; createdAt: number; picture?: unknown } | null;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
  } catch {
    throw new Error(
      "Could not read the pending creation. No new agent was registered.",
    );
  }
  if (!saved) return undefined;
  const now = Date.now();
  if (
    typeof saved.key !== "string" ||
    !UUID.test(saved.key) ||
    !Number.isFinite(saved.createdAt) ||
    saved.createdAt > now ||
    now - saved.createdAt >= RETRY_WINDOW ||
    (saved.picture !== undefined && typeof saved.picture !== "string")
  )
    throw new Error(
      "This pending creation cannot be retried safely. Check the agent list before creating with a different name.",
    );
  return {
    storageKey,
    key: saved.key,
    ...(saved.picture ? { picture: saved.picture } : {}),
    createdAt: saved.createdAt,
  };
}

const FIRST_AGENT = "first-agent";

const ordinarySlot = (target: string, subject: string, name: string) =>
  PREFIX + scopeKey(target, subject, name);

/** The first agent's requests pending for the name, by community. */
function firstAgentIntents(target: string, subject: string, name: string) {
  const firstPrefix = `${ordinarySlot(target, subject, name).slice(0, -1)},${JSON.stringify(FIRST_AGENT)},`;
  const found: { community: string; intent: RegistrationIntent }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const storageKey = localStorage.key(i);
    if (!storageKey?.startsWith(firstPrefix)) continue;
    try {
      const intent = savedIntent(storageKey);
      if (intent)
        found.push({
          community: JSON.parse(storageKey.slice(PREFIX.length))[4],
          intent,
        });
    } catch {
      // An unusable intent can't be replayed, so it doesn't hold the name.
    }
  }
  return found;
}

function validOrdinary(target: string, subject: string, name: string) {
  try {
    return savedIntent(ordinarySlot(target, subject, name));
  } catch {
    return undefined;
  }
}

/** Copies a first agent's request into the ordinary slot, which the Stable
 * build reads, so its retry replays the same key. A pending ordinary request
 * is never replaced; an expired or corrupt record may be. */
function mirror(
  target: string,
  subject: string,
  name: string,
  intent: RegistrationIntent,
) {
  if (validOrdinary(target, subject, name)) return;
  try {
    localStorage.setItem(
      ordinarySlot(target, subject, name),
      JSON.stringify({
        key: intent.key,
        createdAt: intent.createdAt,
        ...(intent.picture ? { picture: intent.picture } : {}),
      }),
    );
  } catch {
    // Without the copy only this build can recover the first agent's request.
  }
}

/** An ordinary creation of this name that may have registered without its
 * response arriving. A first agent's request for the same name replays it
 * first, so one name never has two outstanding requests started apart. A
 * copy of a first agent's own request is not one. */
export function pendingOrdinary(
  target: string,
  subject: string,
  name: string,
): RegistrationIntent | undefined {
  const ordinary = validOrdinary(target, subject, name);
  return ordinary &&
    !firstAgentIntents(target, subject, name).some(
      ({ intent }) => intent.key === ordinary.key,
    )
    ? ordinary
    : undefined;
}

/** The community of a first agent's request that may have registered without
 * its response arriving. An ordinary creation of the same name replays it
 * rather than allocate a second agent, unless a different ordinary request is
 * pending, which goes first. */
export function pendingFirstAgent(
  target: string,
  subject: string,
  name: string,
): Readonly<{ community: string }> | undefined {
  const pending = firstAgentIntents(target, subject, name);
  if (pendingOrdinary(target, subject, name)) return undefined;
  return pending[0] && { community: pending[0].community };
}

/** Persist only the intent, never the credential or owner proof. */
export function registrationIntent(
  target: string,
  subject: string,
  name: string,
  picture?: string,
  first?: Readonly<{ community: string }>,
): RegistrationIntent {
  // A first agent's request differs from an ordinary one, and from another
  // community's, so none of them may replay another's key.
  const storageKey =
    PREFIX +
    (first
      ? JSON.stringify([target, subject, name, FIRST_AGENT, first.community])
      : scopeKey(target, subject, name));
  const saved = savedIntent(storageKey);
  if (saved) return saved;
  const now = Date.now();
  const key = crypto.randomUUID();
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ key, createdAt: now, ...(picture ? { picture } : {}) }),
    );
  } catch {
    throw new Error(
      "Could not save the pending creation. No new agent was registered.",
    );
  }
  const created = {
    storageKey,
    key,
    ...(picture ? { picture } : {}),
    createdAt: now,
  };
  if (first) mirror(target, subject, name, created);
  return created;
}

/** Whether `intent` may be too old for Beekeeper to replay: by its own age,
 * else, for an intent saved without one, by its pending creation's. An age
 * neither records can't be shown to be inside the window. */
export function registrationExpired(intent: RegistrationIntent) {
  let createdAt = intent.createdAt;
  if (createdAt === undefined)
    try {
      const saved = JSON.parse(
        localStorage.getItem(intent.storageKey) ?? "null",
      );
      if (saved?.key === intent.key) createdAt = saved.createdAt;
    } catch {
      // Unreadable, so its age is unknown.
    }
  return (
    typeof createdAt !== "number" ||
    !Number.isFinite(createdAt) ||
    Date.now() - createdAt >= RETRY_WINDOW
  );
}

export function clearRegistration(intent: RegistrationIntent) {
  try {
    const saved = JSON.parse(localStorage.getItem(intent.storageKey) ?? "null");
    if (saved?.key === intent.key) localStorage.removeItem(intent.storageKey);
  } catch {
    // Retaining a completed key is safe: the server replays the same identity.
  }
  try {
    const [target, subject, name, kind] = JSON.parse(
      intent.storageKey.slice(PREFIX.length),
    );
    const slot = ordinarySlot(target, subject, name);
    const copy = JSON.parse(localStorage.getItem(slot) ?? "null");
    if (kind === FIRST_AGENT && copy?.key === intent.key)
      localStorage.removeItem(slot);
    // What was pending beside it is still recoverable by Stable, too.
    const [other] = firstAgentIntents(target, subject, name);
    if (other) mirror(target, subject, name, other.intent);
  } catch {
    // The copy only helps the Stable build recover.
  }
}
