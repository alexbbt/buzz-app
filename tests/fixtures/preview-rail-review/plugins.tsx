import { Context } from "@deepseek-ai/cordis";
import * as links from "../../../src/bundled/links";
import { LinkPreview } from "../../../src/bundled/link-previews/LinkPreview";
import {
  createLoader,
  type Loader,
} from "../../../src/bundled/link-previews/loader";
import type { ComponentType } from "react";
import type { DraftLinkPreviewProps } from "../../../src/features/conversation/contracts";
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
  // The photos-and-links message: two pages found, three only a title.
  "https://daily.example.org/2026/12/09/waterfront-transit-line": {
    siteName: "The Example Daily",
    title: "Council approves waterfront transit line after two-year review",
    description:
      "The 6-mile line will link the ferry terminal to downtown by 2029.",
    image: "https://img.example.org/news/skyline.png",
  },
  "https://times.example.org/business/port-strike-ends": {
    title: "Subscribe to keep reading",
  },
  "https://science.example.org/oceans/gliders-map-deep-currents": {
    siteName: "Example Science Weekly",
    title: "Autonomous gliders map deep-sea currents off the coast",
    description: "A fleet of 40 drones spent a winter under the shelf.",
    image: "https://img.example.org/news/ocean.png",
  },
  "https://herald.example.org/local/storm-recovery": {
    title: "The Example Herald",
  },
  "https://post.example.org/world/summit-talks": {
    title: "Sign in to The Example Post",
  },
  // A page with only a title reads as empty.
  "https://quiet.example.org/one": { title: "Quiet page" },
  "https://quiet.example.org/two": { title: "Another quiet page" },
  "https://quiet.example.org/three": { title: "Yet another quiet page" },
};
type Paint = (
  draw: OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
) => void;
/** News thumbnails drawn locally: a city at dusk and the open sea. */
const thumbnails: Record<string, Paint> = {
  "https://img.example.org/news/skyline.png": (draw, w, h) => {
    const sky = draw.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#f6b26b");
    sky.addColorStop(0.6, "#c2577a");
    sky.addColorStop(1, "#3b2a59");
    draw.fillStyle = sky;
    draw.fillRect(0, 0, w, h);
    let x = 0;
    let i = 0;
    while (x < w) {
      const bw = 50 + ((i * 37) % 70);
      const bh = h * (0.25 + ((i * 53) % 40) / 100);
      draw.fillStyle = i % 2 ? "#2a1f3d" : "#33264a";
      draw.fillRect(x, h - bh, bw, bh);
      draw.fillStyle = "rgb(255 220 150 / 0.7)";
      for (let wy = h - bh + 14; wy < h - 20; wy += 22)
        for (let wx = x + 8; wx < x + bw - 10; wx += 16)
          if ((wx + wy + i) % 3) draw.fillRect(wx, wy, 6, 9);
      x += bw + 6;
      i++;
    }
    draw.fillStyle = "#1c1530";
    draw.fillRect(0, h * 0.86, w, h * 0.14);
    draw.fillStyle = "#e9e3f5";
    draw.fillRect(w * 0.1, h * 0.84, w * 0.8, 10);
  },
  "https://img.example.org/news/ocean.png": (draw, w, h) => {
    const sea = draw.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, "#9ed8f0");
    sea.addColorStop(0.45, "#2c7fb8");
    sea.addColorStop(1, "#0b2545");
    draw.fillStyle = sea;
    draw.fillRect(0, 0, w, h);
    draw.strokeStyle = "rgb(255 255 255 / 0.35)";
    draw.lineWidth = 3;
    for (let y = h * 0.5; y < h; y += 26) {
      draw.beginPath();
      for (let x = 0; x <= w; x += 20)
        draw.lineTo(x, y + Math.sin(x / 40 + y) * 6);
      draw.stroke();
    }
    draw.fillStyle = "#f2c14e";
    draw.beginPath();
    draw.ellipse(w * 0.55, h * 0.62, 120, 26, -0.15, 0, 7);
    draw.fill();
    draw.fillStyle = "#d1495b";
    draw.fillRect(w * 0.55 - 8, h * 0.62 - 70, 14, 60);
  },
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
    const scene = thumbnails[url];
    if (draw && scene) scene(draw, 1200, 630);
    else if (draw) {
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
// `large` stands in for a renderer that declares its cards media, which the
// bundled web card doesn't: fixture-only, to show where such cards would go.
function web(large?: Large): PluginModule {
  return {
    inject: ["conversation"],
    apply(ctx) {
      const loader = createLoader(host as never);
      // The bundled loader crops to a small square thumbnail; a large card
      // needs the picture at full size.
      const full = createLoader(
        host as never,
        Date.now,
        async (image) => image,
      );
      ctx.effect(() => () => {
        loader.stop();
        full.stop();
      });
      ctx.conversation.registerLinkPreview({
        id: "web",
        title: "Web page preview",
        matches: wantsCard,
        order: 100,
        drafts: true,
        rail: true,
        ...(large ? { media: () => ({ aspect: large.aspect }) } : {}),
        component: (props) =>
          large && props.size === "large" ? (
            <large.Card {...props} loader={full} />
          ) : (
            <LinkPreview {...props} loader={loader} />
          ),
      });
    },
  };
}

export type Large = Readonly<{
  aspect: number;
  Card: ComponentType<DraftLinkPreviewProps & { loader: Loader }>;
}>;

/** A conversation with the bundled links, web cards and voice notes. */
export function makeConversation(large?: Large) {
  const modules: Record<string, PluginModule> = {
    "buzz.links": links,
    "buzz.web-previews": web(large),
    "buzz.voice-notes": voiceNotes,
  };
  const root = new Context();
  const runtime = new PluginRuntime(
    root,
    async (plugin) => modules[plugin.manifest.id] ?? links,
  );
  const conversation = new ConversationService(root);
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
  return conversation;
}

export const conversation = makeConversation();
