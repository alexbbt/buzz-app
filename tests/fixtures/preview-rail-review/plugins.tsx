import { Context } from "@deepseek-ai/cordis";
import * as links from "../../../src/bundled/links";
import { LinkPreview } from "../../../src/bundled/link-previews/LinkPreview";
import { createLoader } from "../../../src/bundled/link-previews/loader";
import { wantsCard } from "../../../src/bundled/link-previews/safety";
import * as voiceNotes from "../../../src/bundled/voice-notes";
import { ConversationService } from "../../../src/features/conversation/service";
import type { HostPage } from "../../../src/features/host/service";
import type { PluginModule } from "../../../src/plugins/api";
import { PluginRuntime } from "../../../src/plugins/runtime";

// The bundled web card with a fake page reader: no network.
const pages: Record<string, HostPage["preview"]> = {
  "https://example.org/blog/rail-launch": {
    siteName: "Example Blog",
    title: "One row for everything a message carries",
    description: "Link cards, files and voice notes now share one row.",
    image: "https://img.example.org/launch.png",
  },
  "https://docs.example.org/guides/rail": {
    siteName: "Example Docs",
    title: "Preview rail: authoring guide",
    description: "How plugin cards fit the small slot.",
    image: "https://img.example.org/docs.png",
  },
  "https://news.example.org/2026/12/rail": {
    siteName: "Example News",
    title: "Chat apps rethink link previews",
    description: "Quieter cards, fewer surprises.",
    image: "https://img.example.org/news.png",
  },
  "https://tracker.example.org/issues/482": {
    siteName: "Example Tracker",
    title: "Rail tiles crop the top of screenshots",
    description: "Open · assigned to Robin Example",
  },
  "https://design.example.org/boards/rail": {
    siteName: "Example Design",
    title: "Preview rail board",
    description: "Twelve frames, last edited yesterday.",
    image: "https://img.example.org/board.png",
  },
  "https://wiki.example.org/rail-faq": {
    siteName: "Example Wiki",
    title: "Preview rail FAQ",
    description: "Answers for plugin authors.",
  },
  "https://status.example.org/": {
    siteName: "Example Status",
    title: "All systems operational",
    description: "Updated two minutes ago.",
  },
  // A page with only a title reads as empty.
  "https://quiet.example.org/one": { title: "Quiet page" },
  "https://quiet.example.org/two": { title: "Another quiet page" },
  "https://quiet.example.org/three": { title: "Yet another quiet page" },
};
const hue = (url: string) =>
  [...url].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 360;
const host = {
  readPage: async (url: string): Promise<HostPage> => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return {
      status: 200,
      preview: pages[url] ?? {
        siteName: new URL(url).hostname,
        title: `Page at ${new URL(url).hostname}${new URL(url).pathname}`,
        description: "A page with something to say.",
      },
    };
  },
  requestBytes: async ({ url }: { url: string }) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    const canvas = new OffscreenCanvas(1200, 630);
    const draw = canvas.getContext("2d");
    if (draw) {
      const fill = draw.createLinearGradient(0, 0, 1200, 630);
      fill.addColorStop(0, `hsl(${hue(url)} 70% 62%)`);
      fill.addColorStop(1, `hsl(${hue(url) + 60} 60% 50%)`);
      draw.fillStyle = fill;
      draw.fillRect(0, 0, 1200, 630);
    }
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return {
      status: 200,
      headers: { "content-type": "image/png" },
      body: new Uint8Array(await blob.arrayBuffer()),
    };
  },
};

// Registered as src/bundled/link-previews registers it, minus its Tauri check.
const web: PluginModule = {
  inject: ["conversation"],
  apply(ctx) {
    const loader = createLoader(host as never);
    ctx.effect(() => () => loader.stop());
    ctx.conversation.registerLinkPreview({
      id: "web",
      title: "Web page preview",
      matches: wantsCard,
      order: 100,
      drafts: true,
      rail: true,
      component: (props) => <LinkPreview {...props} loader={loader} />,
    });
  },
};

const modules: Record<string, PluginModule> = {
  "buzz.links": links,
  "buzz.web-previews": web,
  "buzz.voice-notes": voiceNotes,
};
const root = new Context();
const runtime = new PluginRuntime(
  root,
  async (plugin) => modules[plugin.manifest.id] ?? links,
);
export const conversation = new ConversationService(root);
runtime.reconcile(
  Object.keys(modules).map((id) => ({
    manifest: { id, name: id, apiVersion: 1 as const },
    enabled: true,
    source: "bundled" as const,
    revision: "1",
    previous: null,
    reloadable: false,
    error: null,
  })),
);
