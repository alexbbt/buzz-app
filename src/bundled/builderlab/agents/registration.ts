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

/** An ordinary creation of this name that may have registered without its
 * response arriving. A first agent's request for the same name replays it
 * first, so one name never has two outstanding requests started apart. */
export function pendingOrdinary(
  target: string,
  subject: string,
  name: string,
): RegistrationIntent | undefined {
  try {
    return savedIntent(PREFIX + scopeKey(target, subject, name));
  } catch {
    return undefined;
  }
}

/** The community of a first agent's request that may have registered without
 * its response arriving. An ordinary creation of the same name replays it
 * rather than allocate a second agent: Stable doesn't know these requests,
 * and an ordinary pending creation of its own takes precedence. */
export function pendingFirstAgent(
  target: string,
  subject: string,
  name: string,
): Readonly<{ community: string }> | undefined {
  if (pendingOrdinary(target, subject, name)) return undefined;
  const ordinary = PREFIX + scopeKey(target, subject, name);
  const firstPrefix = `${ordinary.slice(0, -1)},"first-agent",`;
  for (let i = 0; i < localStorage.length; i++) {
    const storageKey = localStorage.key(i);
    if (!storageKey?.startsWith(firstPrefix)) continue;
    try {
      if (savedIntent(storageKey))
        return { community: JSON.parse(storageKey.slice(PREFIX.length))[4] };
    } catch {
      // An unusable intent can't be replayed, so it doesn't hold the name.
    }
  }
  return undefined;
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
      ? JSON.stringify([target, subject, name, "first-agent", first.community])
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
  return { storageKey, key, ...(picture ? { picture } : {}), createdAt: now };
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
}
