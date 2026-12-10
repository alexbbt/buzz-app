// Whether turns the app stopped by closing or reloading resume at startup
// without asking, as the owner chose in Settings → Agent setup. Off unless
// chosen. The device also keeps which turns it resumed that way: a turn the
// app stops again, as it would if that turn crashed it, asks the owner next
// time instead of resuming at every start.
import type { AgentStore } from "./store";

export const AUTO_RESUME_KEY = "buzz.agents.resume-interrupted.v1";
export const AUTO_RESUMED_KEY = "buzz.agents.auto-resumed.v1";
/** A mention older than this asks the owner: after a long time away, they may
 * no longer want it done. */
export const AUTO_RESUME_MAX_AGE_SECONDS = 24 * 60 * 60;

const ID = /^[0-9a-f]{64}$/;

export const autoResumes = (storage: AgentStore) =>
  storage.get(AUTO_RESUME_KEY) === "on";

/** Settles once the choice is saved; rejects when storage refuses it. */
export const setAutoResumes = (storage: AgentStore, on: boolean) =>
  storage.set(AUTO_RESUME_KEY, on ? "on" : null);

/** The mentions this device last resumed without asking, as saved now, also
 * by another program sharing agent storage. */
export const readAutoResumed = async (storage: AgentStore) =>
  autoResumedOf(await storage.read(AUTO_RESUMED_KEY));

function autoResumedOf(text: string | null): ReadonlySet<string> {
  try {
    const saved: unknown = JSON.parse(text ?? "[]");
    return new Set(
      Array.isArray(saved)
        ? saved.filter(
            (id): id is string => typeof id === "string" && ID.test(id),
          )
        : [],
    );
  } catch {
    return new Set();
  }
}

/** Settles once `ids` are saved; rejects when storage refuses them. */
export const saveAutoResumed = (storage: AgentStore, ids: readonly string[]) =>
  storage.set(AUTO_RESUMED_KEY, ids.length ? JSON.stringify(ids) : null);
