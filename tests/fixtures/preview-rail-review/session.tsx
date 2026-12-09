import type { ConversationService } from "../../../src/features/conversation/service";
import type {
  Attachment,
  ChannelMessage,
} from "../../../src/features/relay/contracts";
import type { RelaySession } from "../../../src/features/relay/session";
import { media } from "./data";
import { conversation as defaultConversation } from "./plugins";

export const people = {
  me: { key: "1".repeat(64), name: "Riley (you)" },
  morgan: { key: "2".repeat(64), name: "Morgan Example" },
  sam: { key: "3".repeat(64), name: "Sam Example" },
  priya: { key: "4".repeat(64), name: "Priya Example" },
};
type Person = keyof typeof people;
const profiles = new Map(
  Object.values(people).map(({ key, name }) => [key, { name }]),
);
const emoji = { status: "ready", entries: [] };
const typing: readonly never[] = [];
const library = { identities: [] };
const directory = { status: "ready", channels: [] };
export const session = {
  viewer: people.me.key,
  messages: {},
  outbox: { supports: () => true },
  emoji: {
    snapshot: () => emoji,
    subscribe: () => () => {},
    ensure: async () => {},
  },
  typing: { snapshot: () => typing, subscribe: () => () => {} },
  presence: {
    status: () => "unknown",
    limited: () => false,
    subscribe: () => () => {},
  },
  channels: { list: () => directory, subscribeList: () => () => {} },
  profiles: {
    snapshot: () => profiles,
    subscribe: () => () => {},
    ensure: async () => {},
  },
  agentChoices: {
    subscribe: () => () => {},
    snapshot: () => library,
  },
  directMessages: { available: false },
  media: () => undefined,
} as unknown as RelaySession;

export type Example = Readonly<{
  id: string;
  from: Person;
  text: string;
  attachments?: readonly Attachment[];
}>;

export const row = ({
  id,
  from,
  text,
  attachments = [],
}: Example): ChannelMessage => ({
  id,
  channelId: "review",
  authorId: people[from].key,
  createdAt: 1789290300,
  content: text,
  mentions: [],
  participants: [],
  attachments: [...attachments],
  reactions: [],
  replyCount: 0,
});

export type Viewer = { items: readonly Attachment[]; index: number };
let openViewer: (viewer: Viewer) => void = () => {};
export const setViewerOpener = (open: (viewer: Viewer) => void) => {
  openViewer = open;
};

/** The real message row, as a channel draws it. */
export function Message({
  example,
  conversation = defaultConversation,
}: {
  example: Example;
  conversation?: ConversationService;
}) {
  const message = row(example);
  const gallery = message.attachments.filter(
    (a) => a.kind === "image" || a.kind === "video",
  );
  return (
    <conversation.ui.Message
      row={message}
      session={session}
      scope={`https://review.example.org:${people.me.key}`}
      profile={{ name: people[example.from].name }}
      media={media}
      onOpenLink={() => true}
      canOpenLink={() => true}
      onOpenMediaReview={(_id, attachment) =>
        openViewer({
          items: gallery,
          index: Math.max(
            0,
            gallery.findIndex((a) => a.url === attachment.url),
          ),
        })
      }
      day={false}
      retry={undefined}
    />
  );
}

/** Opens the gallery stand-in at `attachment`, among `items`. */
export function openMedia(
  items: readonly Attachment[],
  attachment: Attachment,
) {
  openViewer({
    items,
    index: Math.max(
      0,
      items.findIndex((a) => a.url === attachment.url),
    ),
  });
}
