/** Message kinds that may appear as a thread root or reply. */
export const isThreadContent = (event: { kind: number }) =>
  [9, 40002, 40008].includes(event.kind);

type ThreadReference = { rootId: string; parentId: string };

/** NIP-CW surfaces only tagged replies whose parent is the thread root. */
export function isChannelBroadcast(
  event: Parameters<typeof threadReference>[0],
  thread: ThreadReference,
) {
  return (
    thread.rootId === thread.parentId &&
    event.tags.some(([name, value]) => name === "broadcast" && value === "1")
  );
}

/** NIP-10 matches relay ingest: last valid marked root/reply wins; a lone root is not a reply. */
export function threadReference(event: {
  readonly tags: readonly (readonly string[])[];
}) {
  if (references.has(event.tags)) return references.get(event.tags);
  const found = readReference(event.tags);
  references.set(event.tags, found);
  return found;
}

const references = new WeakMap<
  readonly (readonly string[])[],
  ThreadReference | undefined
>();

function readReference(tags: readonly (readonly string[])[]) {
  let root: string | undefined;
  let reply: string | undefined;
  for (const [name, value, , marker] of tags) {
    if (name !== "e" || !value || !/^[0-9a-f]{64}$/i.test(value)) continue;
    if (marker === "root") root = value.toLowerCase();
    if (marker === "reply") reply = value.toLowerCase();
  }
  return reply ? { rootId: root ?? reply, parentId: reply } : undefined;
}
