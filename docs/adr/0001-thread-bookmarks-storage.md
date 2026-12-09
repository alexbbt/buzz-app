# Thread bookmarks live in their own encrypted sidebar coordinate

Status: proposed

Bookmarks are stored like the other sidebar preferences: one replaceable kind
`30078` event authored by the viewer, encrypted to the viewer with NIP-44, at a
new coordinate `thread-bookmarks`. Each bookmark records its channel, thread
root, bookmark title, creation time and, when filed, the workspace it is filed
in. We use this instead of a new event kind (protocol changes start in
block/buzz, and this is private app data) and instead of one event per
bookmark, since the sidebar preference path already handles strong reads,
serialized writes, live sync and the startup cache.

The workspace filing lives in the bookmark, not in `channel-workspaces`. A
Stable build that predates bookmarks reads and rewrites `channel-workspaces`,
and must not meet keys it doesn't understand there. For the same reason the
Bookmarks card is not added to the synced home `sectionOrder`, whose allowlist
an older build enforces; it is placed on this device like plugin cards until
every supported build can read it.

## Consequences

- Deleting a workspace leaves its bookmarks pointing at a missing workspace.
  They show in the Bookmarks card, as unfiled bookmarks do.
- One event holds every bookmark, so it needs a size cap like
  `channel-workspaces` has.
