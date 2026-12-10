import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { diffHighlighterAliases } from "../../../scripts/diff-highlighter-aliases.mjs";

// A two-second tone, served where a relay serves media, so a voice note's
// source passes the row's proxy check and it draws its real player.
function tone() {
  const rate = 24000;
  const samples = rate * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    wav.writeInt16LE(Math.round(Math.sin(i / 24) * 0.08 * 32767), 44 + i * 2);
  return wav;
}

// `vite build` makes a static copy, entered at index.html, with relative
// paths so it can be served from any subpath.
export default ({ command }) => ({
  root: fileURLToPath(
    new URL(command === "build" ? "./" : "../../../", import.meta.url),
  ),
  base: "./",
  configFile: false,
  envDir: false,
  resolve: { alias: diffHighlighterAliases },
  worker: { format: "es" },
  plugins: [
    react(),
    {
      name: "fixture-relay-media",
      configureServer(server) {
        const body = tone();
        server.middlewares.use("/api/relay/media", (_req, res) => {
          res.setHeader("Content-Type", "audio/wav");
          res.setHeader("Content-Length", body.length);
          res.end(body);
        });
      },
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "tone.wav", source: tone() });
      },
    },
  ],
  server: { host: "127.0.0.1", port: 1447, strictPort: true },
});
