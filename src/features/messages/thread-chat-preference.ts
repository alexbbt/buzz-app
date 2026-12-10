import type { DeviceSetting } from "../../shared/device-settings";
import { devicePreference } from "./device-preference";

/** Experimental, device-local: a thread opened in the main pane reads as a
 * flat chat, with Solo's column, rows and composer. Off by default. */
export const threadChatPreference = devicePreference(
  "buzz-thread-chat.v1",
  "buzz-thread-chat-changed",
  false,
);

/** Threads as chats, as a device setting. */
export const threadChatSetting = {
  key: "conversations.threads_as_chats",
  description:
    "Experimental. Shows a thread opened in the main pane as a flat chat, like a Solo chat: one column, every reply in order, and the chat composer.",
  schema: { type: "boolean" },
  applies:
    "Threads in the main pane only; Solo chats and threads in the side pane or inline are unchanged.",
  read: () => ({
    value: threadChatPreference.read(),
    unsaved: threadChatPreference.unsaved(),
  }),
  write: (value) => {
    threadChatPreference.set(value as boolean);
  },
  subscribe: threadChatPreference.subscribe,
} as const satisfies DeviceSetting;
