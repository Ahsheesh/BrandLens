# Frontend — BrandLens

React 19 + Vite + TypeScript. Our own styling; charts are inline SVG and there is no chart library. Base UI
handles dialogs and menus. The folder layout and interface rules are in `CLAUDE.md`.

## Run (dev)

Start the backend on `:8000` first (`uvicorn app.interface.main:app`), then:

```bash
npm install
npm run dev          # http://localhost:5173
```

The app calls `/api/*`; the Vite dev proxy forwards it to `http://localhost:8000` with `/api` stripped.
Override the target with `API_PROXY_TARGET=http://host:port npm run dev`, or bypass the proxy by setting
`VITE_API_BASE` (see `.env.example`).

## Docker

See `RUNNING.md` in the repo root.

## Checks

```bash
npm run build   # type-check, production build and the landing page's size limit
npm run lint    # oxlint, wording, breakpoints, design tokens
npm test        # unit tests
npm run e2e     # screens in a real browser; needs the backend with data, a fresh build, and once:
                # npx playwright install chromium
```

`npm run e2e` compares the landing page and the example with the pictures in `e2e/screenshots/`. After a deliberate
change, `npm run e2e -- --update-snapshots`, then look at them before keeping them.

## Routes

| Path | Screen |
|------|--------|
| `/` | Landing page |
| `/app` | All businesses |
| `/setup` | Add a business |
| `/settings` | Look, language, sound and AI keys |
| `/brands/:brandKey` | Hub |
| `…/details` | Profile, facts, questions, connected accounts |
| `…/analysis` | Over time and repeat checks. `…/answers` (and `…/answers/:observationId`) and `…/languages` are its tabs |
| `…/rivals` | Who is named instead. `…/sources` is its tab |
| `…/fixes`, `…/fixes/:campaignId` | What to do; Campaign Studio. `…/website` and `…/experiments` are its tabs |
| `…/check` | Ask the AIs now |
| `…/story` | Full-screen story |

Old links (`/providers`, `/example`, `…/results`, `…/settings`, `…/gaps`, `…/recommendations`, `…/questions`,
`…/runs/:runId/evidence`) redirect.

## The landing page

One 3D ring stays on screen while the page scrolls. It lives in `src/pages/landing/`:

| File | What it does |
|------|--------------|
| `director.ts` | Turns the scroll position into the ring's pose. The same position always gives the same pose |
| `engine.ts` | The one animation loop, Lenis smooth scrolling and the state the loop shares with React |
| `scene/` | Draws the ring with three.js, loaded after the words |
| `chapters.tsx`, `story.ts` | The words and controls, and the made-up figures behind them |

`/?3d=off` shows the flat ring and `/?3d=on` skips the speed check. Motion off on the device also turns off smooth
scrolling.

## Languages and themes

UI text lives in `src/i18n/{en,hi,mr}/`. Use `t()`, `t.n()` for plurals and `<T>` for `**bold**`. Write whole sentences
with `{placeholders}`, never glue translated fragments together. A new key goes in all three; `npm run lint` checks it.

Hindi and Marathi are loaded only when picked. They were drafted by AI and no native speaker has checked them;
`src/i18n/GLOSSARY.hi.md` and `GLOSSARY.mr.md` list the chosen terms and the strings most in need of review. Theme,
language, sound and the Analytical view switch are stored in the browser's localStorage.
