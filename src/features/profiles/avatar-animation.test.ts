import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { playsAsAvatarAnimation } from "./avatar-animation";
import { pngChunks, webpChunks } from "../messages/image-metadata";

const fixture = (extension: string) =>
  new Uint8Array(
    readFileSync(
      new URL(
        `../../../tests/fixtures/attachment-media/animated.${extension}`,
        import.meta.url,
      ),
    ),
  );
const join = (...parts: Uint8Array[]) => {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    result.set(p, offset);
    offset += p.length;
  }
  return result;
};
const view = (b: Uint8Array) =>
  new DataView(b.buffer, b.byteOffset, b.byteLength);

it.each(["gif", "webp", "png"])(
  "accepts the existing real %s animation bytes",
  (ext) => {
    expect(playsAsAvatarAnimation(fixture(ext))).toBe(true);
  },
);

it.each(["gif", "webp", "png"])(
  "rejects %s canvas dimensions before decoding",
  (ext) => {
    const bytes = fixture(ext);
    if (ext === "gif") view(bytes).setUint16(6, 513, true);
    else if (ext === "png") view(bytes).setUint32(16, 513);
    else {
      const header = webpChunks(bytes)[0]?.payload;
      if (!header) throw new Error("Missing fixture header");
      header.set([0, 2, 0], 4); // width is stored minus one.
    }
    expect(playsAsAvatarAnimation(bytes)).toBe(false);
  },
);

function riff(kind: string, payload: Uint8Array) {
  const result = new Uint8Array(8 + payload.length + (payload.length & 1));
  result.set(new TextEncoder().encode(kind));
  view(result).setUint32(4, payload.length, true);
  result.set(payload, 8);
  return result;
}
function webpFrames(
  count: number,
  edge = 32,
  codec = "VP8L",
  encodedEdge = edge,
) {
  const head = new Uint8Array(10);
  head[0] = 2;
  for (const at of [4, 7]) head.set([(edge - 1) & 255, (edge - 1) >> 8, 0], at);
  const frame = new Uint8Array(16);
  for (const at of [6, 9])
    frame.set([(edge - 1) & 255, (edge - 1) >> 8, 0], at);
  const image = new Uint8Array(codec === "VP8L" ? 5 : 10);
  if (codec === "VP8L") {
    image[0] = 0x2f;
    view(image).setUint32(
      1,
      (encodedEdge - 1) | ((encodedEdge - 1) << 14),
      true,
    );
  } else {
    image.set([0x9d, 1, 0x2a], 3);
    view(image).setUint16(6, encodedEdge, true);
    view(image).setUint16(8, encodedEdge, true);
  }
  const output = join(
    new TextEncoder().encode("RIFF0000WEBP"),
    riff("VP8X", head),
    riff("ANIM", new Uint8Array(6)),
    ...Array.from({ length: count }, () =>
      riff("ANMF", join(frame, riff(codec, image))),
    ),
  );
  view(output).setUint32(4, output.length - 8, true);
  return output;
}

it.each(["VP8L", "VP8 "])(
  "rejects oversized encoded %s frames behind a small rectangle",
  (codec) => {
    expect(playsAsAvatarAnimation(webpFrames(2, 32, codec))).toBe(true);
    expect(playsAsAvatarAnimation(webpFrames(2, 32, codec, 513))).toBe(false);
  },
);

it("bounds a WebP's actual frames by combined canvas storage", () => {
  expect(playsAsAvatarAnimation(webpFrames(96, 400))).toBe(true);
  expect(playsAsAvatarAnimation(webpFrames(64, 512))).toBe(true);
  expect(playsAsAvatarAnimation(webpFrames(65, 512))).toBe(false);
});

it("cross-checks APNG's declared frames and rejects out-of-canvas frames", () => {
  const bytes = fixture("png");
  const chunks = pngChunks(bytes);
  const control = chunks.find((c) => c.kind === "acTL")?.payload;
  if (!control) throw new Error("Missing fixture animation control");
  view(control).setUint32(0, 1);
  expect(playsAsAvatarAnimation(bytes)).toBe(false);
  view(control).setUint32(0, chunks.filter((c) => c.kind === "fcTL").length);
  const frame = chunks.find((c) => c.kind === "fcTL")?.payload;
  if (!frame) throw new Error("Missing fixture frame control");
  view(frame).setUint32(12, 512);
  expect(playsAsAvatarAnimation(bytes)).toBe(false);
});

it("counts GIF image descriptors and rejects truncated sub-blocks", () => {
  // A 512 × 512 canvas has room for 64 frames.
  const head = new Uint8Array([71, 73, 70, 56, 57, 97, 0, 2, 0, 2, 0, 0, 0]);
  const frame = new Uint8Array([44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0]);
  const gif = (count: number, last = frame) =>
    join(
      head,
      ...Array.from({ length: count - 1 }, () => frame),
      last,
      new Uint8Array([59]),
    );
  expect(playsAsAvatarAnimation(gif(64))).toBe(true);
  expect(playsAsAvatarAnimation(gif(65))).toBe(false);
  expect(playsAsAvatarAnimation(gif(2, frame.slice(0, -1)))).toBe(false);
});
