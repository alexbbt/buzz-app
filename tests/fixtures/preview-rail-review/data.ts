import type { Attachment } from "../../../src/features/relay/contracts";
import video from "../message-gallery/assets/sample.mp4";

// Local stand-ins only: generated pictures, a tone the fixture server makes,
// and a fixture video. Nothing is fetched from the network.
const sources = new Map<string, string>();
const at = (name: string) =>
  `https://media.example.org/${encodeURIComponent(name)}`;

type Draw = (draw: CanvasRenderingContext2D, w: number, h: number) => void;

function render(width: number, height: number, paint: Draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const draw = canvas.getContext("2d");
  if (draw) paint(draw, width, height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

const font = (px: number, weight = 500) =>
  `${weight} ${Math.round(px)}px Inter Variable, sans-serif`;

function scenery(label: string, hue: number): Draw {
  return (draw, width, height) => {
    const sky = draw.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, `hsl(${hue} 70% 72%)`);
    sky.addColorStop(1, `hsl(${hue + 40} 60% 52%)`);
    draw.fillStyle = sky;
    draw.fillRect(0, 0, width, height);
    draw.fillStyle = `hsl(${hue + 180} 45% 35% / 0.55)`;
    draw.beginPath();
    draw.moveTo(0, height);
    draw.lineTo(width * 0.35, height * 0.55);
    draw.lineTo(width * 0.6, height * 0.78);
    draw.lineTo(width * 0.82, height * 0.5);
    draw.lineTo(width, height * 0.7);
    draw.lineTo(width, height);
    draw.fill();
    draw.fillStyle = "hsl(48 100% 85%)";
    draw.beginPath();
    draw.arc(width * 0.78, height * 0.25, Math.min(width, height) * 0.08, 0, 7);
    draw.fill();
    draw.fillStyle = "rgb(255 255 255 / 0.92)";
    draw.font = font(Math.min(width, height) / 9, 600);
    draw.fillText(label, width * 0.06, height * 0.16);
  };
}

/** A phone screen: status bar, a title bar and a banner at the top, which a
 * centre crop cuts, then rows down to a tab bar. */
function phone(title: string, banner: string, hue: number, dark = false): Draw {
  return (draw, w, h) => {
    const u = w / 390;
    const bg = dark ? "#111418" : "#f4f5f7";
    const card = dark ? "#1d2228" : "#ffffff";
    const ink = dark ? "#e8eaed" : "#14171a";
    const muted = dark ? "#8b939c" : "#69707a";
    draw.fillStyle = bg;
    draw.fillRect(0, 0, w, h);
    draw.fillStyle = ink;
    draw.font = font(15 * u, 600);
    draw.fillText("9:41", 28 * u, 34 * u);
    draw.fillRect(w - 70 * u, 24 * u, 26 * u, 12 * u);
    draw.font = font(28 * u, 700);
    draw.fillText(title, 20 * u, 100 * u);
    draw.fillStyle = `hsl(${hue} 80% ${dark ? 30 : 92}%)`;
    draw.beginPath();
    draw.roundRect(16 * u, 122 * u, w - 32 * u, 56 * u, 12 * u);
    draw.fill();
    draw.fillStyle = `hsl(${hue} 70% ${dark ? 80 : 30}%)`;
    draw.font = font(15 * u, 600);
    draw.fillText(banner, 32 * u, 156 * u);
    let y = 198 * u;
    let i = 0;
    while (y < h - 120 * u) {
      draw.fillStyle = card;
      draw.beginPath();
      draw.roundRect(16 * u, y, w - 32 * u, 72 * u, 12 * u);
      draw.fill();
      draw.fillStyle = `hsl(${(hue + i * 37) % 360} 55% 60%)`;
      draw.beginPath();
      draw.arc(48 * u, y + 36 * u, 18 * u, 0, 7);
      draw.fill();
      draw.fillStyle = ink;
      draw.font = font(15 * u, 600);
      draw.fillText(`Item ${i + 1}`, 78 * u, y + 32 * u);
      draw.fillStyle = muted;
      draw.font = font(13 * u);
      draw.fillText("Details that matter less", 78 * u, y + 52 * u);
      y += 84 * u;
      i++;
    }
    draw.fillStyle = card;
    draw.fillRect(0, h - 84 * u, w, 84 * u);
    draw.fillStyle = muted;
    for (let t = 0; t < 4; t++) {
      draw.beginPath();
      draw.arc((w / 4) * (t + 0.5), h - 50 * u, 11 * u, 0, 7);
      draw.fill();
    }
  };
}

/** A long page: the heading and summary at the top, paragraphs below. */
function page(title: string): Draw {
  return (draw, w, h) => {
    const u = w / 800;
    draw.fillStyle = "#ffffff";
    draw.fillRect(0, 0, w, h);
    draw.fillStyle = "#14171a";
    draw.font = font(44 * u, 700);
    draw.fillText(title, 64 * u, 120 * u);
    draw.fillStyle = "#69707a";
    draw.font = font(20 * u);
    draw.fillText(
      "Summary · Owner: Robin Example · Updated today",
      64 * u,
      164 * u,
    );
    let y = 230 * u;
    let n = 0;
    while (y < h - 80 * u) {
      if (n % 6 === 0) {
        draw.fillStyle = "#14171a";
        draw.font = font(26 * u, 600);
        draw.fillText(`Section ${n / 6 + 1}`, 64 * u, y + 20 * u);
        y += 56 * u;
      }
      draw.fillStyle = "#d5d9de";
      const line = n % 6 === 5 ? 0.55 : 0.92;
      draw.fillRect(64 * u, y, (w - 128 * u) * line, 14 * u);
      y += 30 * u;
      n++;
    }
  };
}

function image(name: string, width: number, height: number, paint: Draw) {
  const url = at(name);
  sources.set(url, render(width, height, paint));
  return {
    url,
    name,
    mime: "image/jpeg",
    kind: "image",
    dimensions: { width, height },
  } satisfies Attachment;
}

/** An image the relay can't serve: no source, so the row draws its placeholder. */
function missing(name: string, width: number, height: number): Attachment {
  return {
    url: at(name),
    name,
    mime: "image/jpeg",
    kind: "image",
    dimensions: { width, height },
  };
}

export const photos = {
  landscape: image("Harbour.jpg", 1600, 900, scenery("Harbour", 200)),
  portrait: image("Trail.jpg", 900, 1200, scenery("Trail", 320)),
  square: image("Garden.jpg", 1000, 1000, scenery("Garden", 140)),
  panorama: image("Ridge.jpg", 2400, 800, scenery("Ridge", 30)),
  dusk: image("Dusk.jpg", 1200, 900, scenery("Dusk", 260)),
};

export const unavailable = {
  portrait: missing("Expired portrait.jpg", 900, 1200),
  square: missing("Expired square.jpg", 1000, 1000),
  landscape: missing("Expired landscape.jpg", 1600, 900),
  narrow: missing("Expired screenshot.jpg", 1179, 2556),
};

export const tall = {
  checkout: image(
    "Checkout screenshot.jpg",
    1179,
    2556,
    phone("Checkout", "Payment failed: card declined", 0),
  ),
  settings: image(
    "Settings screenshot.jpg",
    1080,
    2400,
    phone("Settings", "Sync paused on this device", 40, true),
  ),
  inbox: image(
    "Inbox screenshot.jpg",
    1179,
    2556,
    phone("Inbox", "3 new replies since you left", 210),
  ),
  scroll: image(
    "Full-page capture.jpg",
    1179,
    5200,
    phone("Order history", "Showing 40 orders", 150),
  ),
  document: image("Design spec.jpg", 1600, 5600, page("Preview rail spec")),
};

sources.set(at("Walkthrough.mp4"), video);
export const clip: Attachment = {
  url: at("Walkthrough.mp4"),
  name: "Walkthrough.mp4",
  mime: "video/mp4",
  kind: "video",
  duration: 2,
  dimensions: { width: 640, height: 360 },
};

const file = (name: string, mime: string, size = 963584): Attachment => {
  const url = at(name);
  sources.set(url, url);
  return { url, name, mime, kind: "file", size };
};
export const files = {
  pdf: file("Q3 planning brief.pdf", "application/pdf"),
  sheet: file(
    "Forecast.xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    48211,
  ),
};

/** The dev server's relay stand-in, where the row draws its real player. A
 * static build has no server, so it plays a bundled file and the row draws
 * its plain audio card. */
const audioSource = (url: string) =>
  import.meta.env.DEV
    ? `/api/relay/media?url=${encodeURIComponent(url)}`
    : "./tone.wav";

// The fixture server answers /api/relay/media with a short tone, so the row
// draws its real player, as it does for a relay's media.
const voiceUrl = `https://media.example.org/media/${"b".repeat(64)}.wav`;
sources.set(voiceUrl, audioSource(voiceUrl));
export const voice: Attachment = {
  url: voiceUrl,
  name: "Voice note.wav",
  mime: "audio/wav",
  kind: "audio",
  voiceNote: true,
  waveform: [10, 20, 60, 90, 40, 20, 50, 80, 100, 30, 10, 60, 20],
  duration: 2,
};

/** An audio clip that isn't a voice note: the row's plain audio card. */
const clipUrl = `https://media.example.org/media/${"c".repeat(64)}.wav`;
sources.set(clipUrl, audioSource(clipUrl));
export const audioClip: Attachment = {
  url: clipUrl,
  name: "Harbour ambience.wav",
  mime: "audio/wav",
  kind: "audio",
  duration: 2,
};

export const media = (url: string) => sources.get(url);

/** Ten 3:2 landscape photos, generated, without labels. */
export const landscapes = Array.from({ length: 10 }, (_, i) =>
  image(`Trip ${i + 1}.jpg`, 1600, 1067, scenery("", (i * 36 + 190) % 360)),
);

/** Ten trip photos in a usual camera-roll mix, interleaved: 6 landscape (4:3
 * and 3:2), 3 portrait (3:4 and 2:3) and 1 square. */
export const tripPhotos = (
  [
    [1600, 1200],
    [1200, 1600],
    [1600, 1067],
    [1600, 1200],
    [1400, 1400],
    [1600, 1067],
    [1067, 1600],
    [1600, 1200],
    [1200, 1600],
    [1600, 1067],
  ] as const
).map(([width, height], i) =>
  image(`Coast ${i + 1}.jpg`, width, height, scenery("", (i * 36 + 190) % 360)),
);
