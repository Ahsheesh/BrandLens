# BrandLens

BrandLens measures whether AI assistants (Gemini, Groq, OpenAI, Claude and others) recommend a small local business
when a customer asks an ordinary question. It asks a fixed set of questions, scores the answers, finds the gaps,
suggests fixes, drafts and publishes campaigns, and checks whether visibility rose afterwards. The interface is in
English, Hindi and Marathi.

It is a final-year B.E. AI & Data Science project by a team of 4. The pilot brands are Gajanan Vada Pav, V.A. Mayekar
Opticians and a local perfume brand (`perfume_pilot`, placeholder name).

## Rules

1. **The scorer is pure.** Nothing in `backend/src/app/analysis/` does I/O or calls an LLM. It may import only its own
   package and the stdlib modules allowlisted in `tests/unit/analysis/test_purity.py`. `recommendation/engine.py`,
   `reasoning.py` and `opportunity.py` are pure too (the test covers the first two).
2. **Gap detection is deterministic.** Only recommendation prose may use an LLM. It may never add, remove or re-rank a
   recommendation. (Today no LLM is used even there: `drafter.py` is only an interface.)
3. **Every recommendation has a non-null `gap_id`** that points to a real gap (PRD AC-7). The validation gate in
   `engine.py` rejects the rest.
4. **Scores use unprompted questions only.** A question that names the brand is stored with `scored: false` and must
   never reach the scorer, the gap rules' coverage figures or the admission counts (PRD §10.1). This applies to the
   Visibility Index as well as Coverage, Prominence and Share of Voice.
5. **Every score and every change carries its uncertainty.** Show an interval with a score, and the smallest detectable
   change (MDE) with a comparison. When there is too little data, say so instead of guessing. Bootstraps are seeded and
   the seed is stored with the run.
6. **Never claim cause.** Write "rose after", never "caused" or "worked", in code, UI text and docs.
7. **Never log or return keys or tokens.** Send LLM provider keys in headers, not URLs, because httpx puts the URL in
   its error messages. Never commit a filled-in env file.
8. **One backend worker.** The job queue lives in process memory, so the server refuses to start with
   `WEB_CONCURRENCY` or `UVICORN_WORKERS` above 1. Don't pass `--workers` to uvicorn either.
9. **Every UI string lives in `frontend/src/i18n/en/`, and also exists in `hi` and `mr`.** Write whole sentences; don't
   join translated fragments. `npm run lint` fails on an unused English key, on a key missing from Hindi or Marathi and on
   a changed `{placeholder}`. Both translations are AI drafts that no native speaker has checked, and the app says so.
10. **Old runs must keep loading and verifying.** Add fields to snapshots; don't rename or remove them.

## Which doc wins

1. `docs/METRICS_v2.md` for how anything is measured, and `docs/CONTRACT.md` for modules, the snapshot and the HTTP API.
2. `PRD_v3.md` (requirements, AC numbers) and `DESIGN_v1.md` (original architecture and rationale). They are older:
   where they disagree with the two above, they lose. For example, the headline is now the Visibility Index, not the
   0.4/0.3/0.3 composite, and a job table replaced Celery and Redis.

If the code and a doc disagree, don't pick one silently: say so, and fix whichever is wrong in the same change. Record a
reversed design decision in the Decisions Log, `DESIGN_v1.md` §7.

Other docs: `RUNNING.md` (full run guide), `DEPLOY.md` (Render + Vercel), `docs/CHANNEL_SETUP.md` (social accounts),
`docs/DETECTOR_VALIDATION.md` (human labelling), `docs/ROADMAP.md`, and the report chapters `docs/01-` to `docs/04-*.md`.
All docs go in lowercase `docs/`.

## Architecture as it is today

Python 3.11 + FastAPI backend, React 19 + Vite + TypeScript frontend. **With `DATABASE_URL` set, brands (with their
questions, boards, facts and rival choices), runs, answers, jobs, schedules, impact events and the AI request log are in
PostgreSQL, as are source, language and website checks; without it they are files under
`DATA_DIR`** (`backend/data` locally, `/data` in Docker). Campaigns and accounts are always files. Both
modes must keep working: the offline demo has no database. **Jobs and the scheduler are threads inside the API process**,
with no message broker.

A run, in `pipeline/runner.py` (shared by the API and the CLI):

```
brand → frozen question set → providers × questions × samples → mention detection
      → score + Visibility Index → gaps → recommendations → stored snapshot
```

Backend packages, in `backend/src/app/`:

| Package | Job |
|---|---|
| `brands/`, `querysets/` | Brand profiles; question templates, customer edits, freezing and hashing |
| `collection/` | LLM adapters, retry, pacing, the request log (`trace.py`), list prices, usage. `synthetic` and `replay` work offline |
| `analysis/` | Pure: mentions, list placement, scores, gaps, run comparison, trend, impact |
| `recommendation/` | Pure: opportunity, priority, validation gate, translatable reasoning |
| `pipeline/` | Runs the steps above and owns their I/O |
| `tracking/` | Run store, answers saved mid-run (`journal.py`), board, impact ledger, experiments, weekly brief, rescoring, verifiable bundles |
| `db/` | PostgreSQL: all SQL (`tables.py`), Alembic migrations, the importer from files |
| `orchestration/` | Repeating runs and the source checks experiments need: due times, daily request limits, the scheduler thread |
| `distribution/` | Campaign Studio: copy, claim check, images, approval gate, channels, OAuth |
| `interface/` | FastAPI routes, response schemas, job manager |
| `config/`, `paths.py` | Settings from env; the only owner of `DATA_DIR` |
| `tracing.py` | Optional OpenTelemetry spans to a local Phoenix; the only place that decides what a span may carry |

`normalization/` and `core/` are empty.

**Source checks** (the Source Map, `pipeline/source_check.py`) are separate from runs: they ask with web search on and read
the cited pages. Nothing from them may reach the Visibility Index or a run's gaps. `collection/sources/` holds the search
services, the page reader and the made-up web for the offline demo.

**Language checks** (`pipeline/language_check.py`) ask the same questions in English, Hindi and Marathi. **Website checks**
(`pipeline/website_check.py`) read the shop's own site and ask no AI. Both are separate from runs too, and their findings never
become gaps or recommendations. All three kinds of check are stored by `tracking/check_store.py`. A real language check gives no
verdict until its language is in `VALIDATED_LANGUAGES`. The pilots' translations (`querysets/translations.py`) are AI drafts that no
native speaker has approved; never mark them approved.

**Experiments** (`analysis/experiment.py`, `tracking/experiments.py`) are planned tests of one fix. A locked plan and a stored
result are never edited or recalculated. They live in the impact ledger's event log. The **weekly brief**
(`analysis/brief.py`) only picks and orders figures that other modules made.

Frontend, in `frontend/src/`:

| Folder | Holds |
|---|---|
| `shell/` | The frame: top bar with the breadcrumb and module switcher (bottom bar on a phone), `paths.ts`, view transitions |
| `dial/` | The ring: what a slice means (`model.ts`), its shapes and motion, `Dial` and `MiniDial`, the words in its middle |
| `brand/` | What several screens work out from a check, and the made-up example (`example.ts`) |
| `pages/` | One folder per screen: `landing`, `brands`, `hub`, `details`, `analysis`, `answers`, `rivals`, `fixes`, `check`, `setup`, `settings`, `story`; `brand/` has the brand layout, Campaign Studio, Source Map, Languages, Website and Experiments |
| `components/` | Pieces grouped by subject |
| `api/`, `styles/`, `settings/` | Client and types; `tokens.css` is the design system; theme, motion, sound, Analytical view |

A business opens on its **Hub**: the ring, one sentence, one next step, and four modules joined to it by wires.
**Details** (profile, facts, questions, accounts), **Analysis** (over time, with Answers and Languages as tabs),
**Rivals** (with Source Map) and **Fixes** (with Website and Experiments, and Campaign Studio behind each draft). The
live check, the story and Settings open from the bar. Old links redirect (`App.tsx`). There is no side menu and no
search box. Charts are inline SVG and there is no chart library. Base UI gives dialogs and menus their keyboard
behaviour; Motion, NumberFlow and Lucide do the rest. All styling is ours.

The landing page is the one 3D screen (`pages/landing/`): `director.ts` turns the scroll position into the ring's pose,
`engine.ts` runs the single frame loop with Lenis, and `scene/` draws it with plain three.js. The chapters and their
controls must work with no 3D at all: `?3d=off` shows the flat ring, and so does a browser that can't draw it.

The ring: one slice is one question asked of every AI. Warm colour fills it from the middle out as more answers name the
business; in a comparison a rival fills it from the edge in, in cool grey; a dashed warm outline is a slice still to
win. Its fill follows the answer weights of `docs/METRICS_v2.md`, so changing a weight means changing `dial/model.ts`.
It decorates and explains the score, which is always the backend's Visibility Index.

## Interface rules

- Each screen answers one question and has one main button.
- Design every screen for loading, empty, error, offline, too little data, long names and practice data.
- Warm (`--heat`, `--you-ink`) means the business: AI said its name, and its one next step. Cool grey (`--rival`) means
  someone else. Neutral means nobody.
- An AI's own words are set in the book typeface (Newsreader). Ours never are.
- Colours, sizes and timings come from `tokens.css`. `scripts/check-design.mjs` rejects raw colours and durations in
  every other style sheet.
- Cards are see-through over a slow background light. No coloured side stripes, rows of identical icon cards, a small
  label above every heading, glow everywhere or cards inside cards.
- Everything works by keyboard, with a visible focus ring, 44px touch targets and WCAG 2.2 AA contrast. Colour is never
  the only clue. The ring and every chart also exist as words.
- The address bar remembers filters and open answers, and Back works.
- Undo instead of "Are you sure?", except where it can't be undone: publishing, cancelling a check, deleting a business
  or a campaign. Publishing is press-and-hold.
- No spinners, no jumping content, no fake progress. Motion off on the device means everything holds still and no
  information is lost.
- Everyday words on the main screens (`check-i18n.mjs` lists the banned ones). The figures behind them sit in
  **Analytical view**, one switch in the top bar.
- Nothing invented: no fake customers, reviews, logos, counters or countdowns. The example business is labelled made up
  wherever it appears.
- The code needed for the landing page stays under 170 KB gzipped (`scripts/check-size.mjs`). three.js is loaded
  lazily, after the words; nothing the first screen needs may import it.
- Also follow [Vercel's interface guidelines](https://github.com/vercel-labs/web-interface-guidelines) and
  [Emil Kowalski's animation standards](https://github.com/emilkowalski/skills).

## Limits the owner set

- **Zero cost:** no paid service and no `terraform apply` without the owner's OK.
- **Scope:** a new tool must support a PRD requirement or an agreed step. An interface change doesn't change scoring or
  gap rules.
- **Honesty:** rule 6 applies to simple words too ("more often since then", never "it worked"). Practice data stays
  marked. Say "untested live" until something has been tested live.
- **Privacy:** real AI answers never enter this public repo or CI logs.
- **Built, with limits:**
  - `make live-limits RUN_LIVE_TESTS=1` tries the free Gemini, Groq and Tavily limits. Untested live.
  - The detector accuracy check in CI skips until a private, version-pinned dataset is packed and configured
    (`docs/DETECTOR_VALIDATION.md`). Labels made by an AI are stated as such; the baseline is never loosened to pass.
  - `make tracing-up` sends OpenTelemetry spans to a local Phoenix. Off by default. Spans go around `analysis/`, never
    inside it, and carry only `tracing._ALLOWED`: no questions, answers, keys or addresses. A new attribute needs a test.
  - `make share` opens a free Cloudflare link and refuses to start unless the app is locked with `ADMIN_TOKEN`.
  - `infra/aws/` describes a temporary AWS server. Never applied; applying it costs money.
- **Still to do, by people:** 5 tries with real business owners (`docs/OWNER_TRIALS.md`) and the labelled answers.

Easy to get wrong:
- A run can find presence, prominence and competitive gaps, plus representation gaps once the owner has confirmed facts.
  Source gaps come only from source checks (`gap_detector.source_gaps`), never from `detect_gaps`.
- Open a web page that the app didn't write itself only through `collection/sources/page_reader.py`. It blocks private
  network addresses and obeys robots.txt.
- The template questions that name the brand are **off by default**. They are asked only if a customer enables them.
- Send every request to a real AI through `collection/trace.py` (`traced_query`), with its own purpose. Requests sent any
  other way are missing from usage and from the daily limits that schedules rely on.
- One small JSON document per brand is a new kind in `brands/documents.py`, which handles both modes, import and removal.
  Any other new kind of stored data needs both modes, a new migration file (never edit an applied one), an import step, and removal
  in `store.delete_brand_data`.
- Records go in `json` columns, not `jsonb`, which reorders keys and rewrites numbers, so old runs would stop verifying.
- Read `paths.DATA_DIR` at call time (`from app import paths`), never `from app.paths import DATA_DIR`, or tests will
  write to the real data folder.

## Commands

```bash
make up                  # Docker: UI on :8080, API docs on :8000/docs
make dev-backend         # local API on :8000 (needs uv)
make dev-frontend        # local UI on :5173 (needs Node 22)

# Offline demo data, no keys needed
cd backend && uv sync && uv run python scripts/run_tracking_loop.py --brand all --providers synthetic

# Backend tests: all, then one file
cd backend && uv run pytest -q
cd backend && uv run pytest -q tests/unit/analysis/test_scorer.py
# PostgreSQL tests skip themselves without this. They WIPE the database, whose name must contain "test"
cd backend && TEST_DATABASE_URL=postgresql://user:password@localhost/brandlens_test uv run pytest -q tests/unit/db

# Backend lint (ruff)
make lint

# Frontend: lint (code, wording, breakpoints, design tokens), tests, type-check + build + size limit
cd frontend && npm ci && npm run lint && npm test && npm run build

# Screen checks in a real browser (accessibility, overflow, errors, behaviour, two saved pictures). Needs the
# backend on :8000 with data, a fresh `npm run build`, and once: npx playwright install chromium
cd frontend && npm run e2e                        # add -- --update-snapshots after a deliberate visual change

# Recompute a stored run from its raw answers, without keys
cd backend && uv run python scripts/export_bundle.py --brand gajanan_vada_pav --out run.zip
cd backend && uv run python scripts/verify_bundle.py run.zip
```

CI (`.github/workflows/ci.yml`) runs both lints, both test suites, the frontend build, the screen checks (on practice
data, without comparing pictures, which differ between systems) and the Docker image builds on every pull request. The backend has no type checker. Tests that call real providers are skipped unless
`RUN_LIVE_TESTS=1` is set. Keys go in `.env.local` at the repo root (copy `.env.example`).

## Where a change goes

| Change | Edit | Also |
|---|---|---|
| Metric or statistic | `analysis/` | `docs/METRICS_v2.md`; check that old bundles still verify |
| Gap rule or threshold | `analysis/gap_detector.py`, `DetectionConfig` in `analysis/types.py` | A threshold change is a methodology change: record it |
| Recommendation action or wording | `recommendation/engine.py`, `reasoning.py`, prior in `opportunity.py` | `backend/src/app/recommendation/REASONING_KEYS.md` and the `en` strings |
| Question template | `querysets/templates.py` | Changes the question-set hash, so trends start a new baseline |
| LLM provider | `collection/providers/`, `collection/registry.py`, `config/settings.py` | `.env.example`, `docs/CONTRACT.md` §1 |
| Snapshot field | `tracking/snapshot.py`, `pipeline/runner.py` | `interface/schemas.py`, `frontend/src/api/types.ts`, `docs/CONTRACT.md` §5 |
| API route | `interface/main.py`, `interface/schemas.py` | `frontend/src/api/`, `docs/CONTRACT.md` §7 |
| Publishing channel | `distribution/channels/` | Approval gate and claim check still apply; `docs/CHANNEL_SETUP.md` |
| UI text | `frontend/src/i18n/en/`, `hi/`, `mr/` | A new namespace goes in `i18n/index.tsx` and each language's `index.ts` |
| A new screen | `pages/`, `App.tsx`, `shell/paths.ts` | A way to reach it from its module, and the list in `frontend/e2e/screens.spec.ts` |
| Styling | `frontend/src/styles/` | Use tokens and the standard breakpoints (480, 640, 900, 1100px) |

Tests mirror the source tree under `backend/tests/unit/`. Frontend tests sit next to the file they test.
