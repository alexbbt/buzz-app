# Preview rail: open questions

A review page for the preview rail's open design questions. Every row is the
real `MessageRow` and composer from the shipped stack; alternatives are
fixture-only CSS on a wrapper (see `styles.css`), never product code.

```sh
bin/pnpm exec vite --config tests/fixtures/preview-rail-review/vite.config.mjs
```

Then open <http://127.0.0.1:1447/tests/fixtures/preview-rail-review.html>.
It opens on the chosen layout, a fluid two-row masonry (`masonry.ts` lays it
out, `photo-masonry.tsx` measures and draws it). `?show=decide` has the six
layouts it was chosen from, and `?show=all` every question. Filter with
`?show=unavailable|crop|alignment|discoverability|links|video|mixed`
and `&theme=dark`. The config serves `/api/relay/media` with a tone, so voice
notes draw their real player.

For a static copy that serves from any subpath, entered at `index.html`:

```sh
bin/pnpm exec vite build --config tests/fixtures/preview-rail-review/vite.config.mjs --outDir /tmp/preview-rail-review-dist --emptyOutDir
```

Without the dev server, voice notes and audio clips draw the plain audio card.

- `shoot.mjs <dir>` screenshots each section and reports console errors.
- `check-masonry.mjs <dir>` checks the masonry panels at 1200 to 340px wide
  (rows fill the width, 15rem tall, "+N", no white bands, first frame final)
  and saves `masonry-<width>.png`. `URL=` points it at a static copy.
- `shoot-decide.mjs <dir>` screenshots `?show=decide` as `decide.png`.
- `shoot-scenarios.mjs <dir>` screenshots each photos-and-links scenario
  (`?show=pl-1` to `pl-8`) at 880px and 480px as `pl-<n>-<slug>-<width>.png`.
- `tab-check.mjs` reports how much of each focused card shows as Tab walks a
  rail, in Chromium and WebKit.

Type-check with
`bin/pnpm exec tsc --project tests/fixtures/preview-rail-review/tsconfig.json --noEmit`.
