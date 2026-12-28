# Running the platform

For an overview of what the project does, see [README.md](README.md).

## Option 1: Docker (recommended on any PC)

You only need Docker. Python, Node, uv and an IDE aren't required.

```bash
git clone https://github.com/Ahsheesh/BrandLens.git && cd BrandLens
cp .env.example .env.local        # optional: add ANY one provider key (see below)
make up                           # same as: docker compose up --build -d
```

Then open:
- UI: **http://localhost:8080**
- API docs (Swagger): **http://localhost:8000/docs**

Docker also starts a PostgreSQL database for brands, runs, jobs and schedules. You don't have to set anything up.

On the first start, the backend seeds **synthetic offline demo data** for the 3 pilot brands, 3 rounds each, so the
dashboard is never empty. The UI labels this data as synthetic. Real runs appear alongside it. To skip seeding,
start with `SEED_DEMO=0 make up`. This has to be a shell variable; setting it in `.env.local` has no effect.

Every start also runs the storage migration below against `$DATA_DIR` automatically (idempotent, a no-op once a
volume is current — see *Upgrading old snapshot history* further down), and the backend container itself runs as a
non-root user: it starts as root only long enough to fix ownership of a fresh or pre-existing `/data` volume, then
drops privileges before running any application code. This matters mainly if you bind-mount a host directory at
`/data` instead of the named `brandlens-data` volume — the container will `chown` it to its internal `app` user
(uid 1000), which is harmless but worth knowing before pointing it at a directory you care about the ownership of.

### Repo inside OneDrive (Windows)
OneDrive turns synced files into cloud placeholders, and `docker compose build` fails on them with
`invalid file request <path>`. Either clone outside OneDrive (e.g. `C:\dev`), or mirror to a local folder and
build from there (PowerShell, from the repo root; re-run after every code change):
```powershell
robocopy . "$env:USERPROFILE\brandlens-build" /MIR /XD node_modules .venv dist .git __pycache__ /XF *.pyc
docker compose --project-directory "$env:USERPROFILE\brandlens-build" up --build -d
```

### Bring your own model
Put any key you have in `.env.local`. That file is gitignored, so it never gets committed. Then restart with `make up`.

| Provider            | Variables                                                 |
|---------------------|-----------------------------------------------------------|
| Google Gemini       | `GEMINI_API_KEY` (optional `GEMINI_MODEL`, default `gemini-3.1-flash-lite`) |
| OpenAI              | `OPENAI_API_KEY` (optional `OPENAI_MODEL`, `OPENAI_BASE_URL`) |
| Groq                | `GROQ_API_KEY` (optional `GROQ_MODEL`, default `openai/gpt-oss-120b`) |
| OpenRouter          | `OPENROUTER_API_KEY` (optional `OPENROUTER_MODEL`, default `meta-llama/llama-3.3-70b-instruct:free`) |
| Anthropic Claude    | `ANTHROPIC_API_KEY` (optional `ANTHROPIC_MODEL`, default `claude-haiku-4-5-20251001`) |
| Ollama (local)      | `OLLAMA_BASE_URL=http://host.docker.internal:11434`, `OLLAMA_MODEL` |
| Any OpenAI-compatible endpoint | `CUSTOM_LLM_BASE_URL`, `CUSTOM_LLM_API_KEY`, `CUSTOM_LLM_MODEL` |

`make check-setup` lists what is set and what each missing key would switch on; `make check-setup ARGS=--live` also sends
one tiny request to each configured AI and says whether it works (in Docker:
`docker compose exec backend python scripts/check_setup.py --live`). It never prints a key.

With `providers=auto` (the default), the pipeline queries **every** configured provider. With no keys, it falls back to
synthetic data. `make providers` shows what's configured; keys are never printed.

Free tiers rate-limit quickly. Calls that hit 429, 5xx or a timeout are retried with backoff, honouring `Retry-After`.
A provider that fails 3 calls in a row is skipped for the rest of the run, and the run is saved as `partial`.
Never commit a filled-in env file. If a key does leak, revoke it at the provider.

### Run the pipeline and view results from the terminal
```bash
make run                                              # all brands, auto providers
make run BRAND=gajanan_vada_pav PROVIDERS=gemini SAMPLES=3
make run BRAND=gajanan_vada_pav ARGS=--record         # also saves responses for offline replay

make report BRAND=gajanan_vada_pav                    # metrics + CI, gaps, recommendations
make evidence BRAND=gajanan_vada_pav                  # raw answers with mentions highlighted
make history BRAND=gajanan_vada_pav                   # score trend across runs
make report                                           # one line per brand
```
You can also start a run from the UI (**Ask again**, which can be stopped while it runs) or through
the API (`POST /brands/{key}/runs`, then `GET /jobs/{id}` or `POST /jobs/{id}/cancel`). A cancelled run saves nothing.

While a run is going, the Check screen shows one row per AI with its own progress and state (running, **waiting 40s —
rate limited**, skipped, done). If one AI is stuck on a rate limit, press **Skip** on its row: the run finishes with the
other AIs and is saved as `partial`. **Finish now with answers so far** skips every AI and scores what was already
collected. An AI with no successful answer for 2 minutes is skipped automatically. API: `POST /jobs/{id}/skip` with
`{"provider_id": "groq"}` or `{"provider_id": null}`.

### How a run works (and what "0/60" means)
A run asks each selected AI every **scored question** a few times, then scores the answers.
The counter on the Check screen counts API calls: **questions × answers per question × providers**. With 20 questions (the pilots have 17–18),
Standard depth (3) and one provider, that is 60 calls.

- **Depth: Quick (1), Standard (3) or Thorough (5).** An LLM gives a slightly different answer each time it is asked.
  Asking each question several times gives a steadier score and a narrower confidence range, at the cost of more
  API calls. Use Quick on tight free-tier quotas.
- **Round** only exists for the offline synthetic provider, where each run simulates a later week to build a demo
  trend. It is picked automatically now; `--round` on the CLI still overrides it.

### Repeating runs
On a brand's **Analysis** page, **Repeat automatically** runs the analysis every day or every week at an hour you choose.
- It never uses Anthropic, whose one-time trial credit is kept for manual runs.
- It is refused if all schedules together would send an AI more requests in one day than its limit. The limits are the
  published free tiers; if your account allows more, set `DAILY_REQUEST_LIMITS` in `.env.local`.
- When a run is due but another is still going, today's limit has no room, or no chosen AI is connected, that run is
  skipped and the page says why.
- If the server was off at the due time, one run starts when it is back, however many were missed.
- With `ADMIN_TOKEN` set, changing a schedule needs it.

The API is `GET/PUT/DELETE /brands/{key}/schedule`.

### Testing one fix (experiments)
Choose **Test this fix** on a suggestion or on a page in the Source Map. You pick the questions it should help and see the
smallest change the test could detect. Then: 3 checks, make the fix, wait 14 days, 3 more checks, one result.
- Don't make the fix before the first checks are in. The page tells you when.
- Turn on **Repeat automatically** so the checks happen by themselves. For a Source Map page they are started for you, which
  uses that service's requests.
- To try it without keys, use simulated data: there is no waiting time, so run three analyses, choose **I made this fix**,
  and run three more.

### Comparing languages and checking the website
**Compare languages** is a tab on Answers and the website check is a tab on Fixes. Both work without keys (simulated answers, a made-up site).
- **Compare languages**: read the Hindi and Marathi questions first, fix them and tick **Approved**; they are AI drafts. A real check
  asks every question in three languages, 3 times each by default: 153 requests for Gajanan Vada Pav, more than Groq's 100 a
  day. The page says when a check doesn't fit; ask once instead, which finds only large differences.
- **Check your website**: confirm the shop's facts in **Details** first, because the code to paste is made only from them.

### Sharing a temporary link
`make share` gives the app running on this computer a public `https://....trycloudflare.com` address through a free
[Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/)
(no account). Without `cloudflared` installed, `make share ARGS=--docker` runs it from its image (Linux).
- Set `ADMIN_TOKEN` (16 characters or more) in `.env.local` and run `make up` again first. It refuses to start
  without one, or when the running app is not locked.
- The lock covers real AI checks, publishing, connecting accounts and deleting. Anyone with the link can still **see
  everything** (answers and confirmed facts included), add and edit businesses, change campaign text, boards and
  experiments, and run practice checks. Send it only to people you mean to, and press Ctrl+C when you are done.
- Quick tunnels are for testing: the address changes each time and Cloudflare promises no uptime. If `cloudflared`
  has a `~/.cloudflared/config.yaml`, rename it while you use this.

### Tracing runs with Phoenix
`make tracing-up` starts the app with [Phoenix](https://github.com/Arize-ai/phoenix) and sends it OpenTelemetry spans:
open http://localhost:6006. Off otherwise: nothing is sent without `TRACING_ENDPOINT`, and the default image does not
even include the packages.
- Spans show the steps of a run or check, how long each took, and each AI request's model, tokens and short error code.
  They never hold a question, an answer, a key, a web address, a business name or an error's text.
- Phoenix has no login here, so its port is bound to this computer only. Don't publish it more widely.
- Without Docker: `cd backend && uv sync --extra tracing`, run Phoenix yourself, then set
  `TRACING_ENDPOINT=http://localhost:6006`. In Docker, set it in the shell or `.env` (`make tracing-up` does), not in
  `.env.local`.
- The request log that the usage page and daily limits use is separate and works the same either way.

### Checking the free limits (sends real requests)
`make live-limits RUN_LIVE_TESTS=1` sends three requests to Gemini, three to Groq and one Tavily search, and prints how
long each took, the tokens used and what the service says is left. No answer or key is printed. The requests are
logged and count towards today's limits. A service without a key, or without room today, is skipped. The same check
runs as a test with `RUN_LIVE_TESTS=1`. **Untested live:** it has only been run against faked services.

### If the server stops during a run
Answers are saved as they arrive. A run that had not started yet starts after the restart. A run that was cut off shows
as interrupted, and about 10 minutes later its saved answers are scored as a `partial` run. A run you cancel saves nothing.

### Choosing the questions
Open a brand, then **Details** → the questions (`/brands/<key>/details#questions`). You can:
- see exactly what the AIs are asked;
- switch suggested questions off, or fix awkward or duplicate ones;
- add your own, such as "best vada pav near Dadar station".

A question that contains the brand's own name (or an alias) is still asked and can be shown on Answers, but it is **not
scored**, because a mention is guaranteed. Saving a changed list starts a new baseline on the trend chart. **Reset to
suggested questions** returns to the original set and its baseline. The API is `GET/PUT/DELETE /brands/{key}/questions`.

### Switching PCs / pulling a teammate's changes
```bash
git pull && make up      # rebuilds images with the new code; your .env.local stays local
```
Each PC keeps its own history in its Docker volumes. To share real runs, commit nothing; send a copy of the database:
```bash
docker compose exec -T db pg_dump -U brandlens -Fc brandlens > brandlens.dump          # on the PC that has the runs
docker compose stop backend                                                          # on the other PC:
docker compose exec -T db pg_restore -U brandlens -d brandlens --clean --if-exists < brandlens.dump   # REPLACES its data
docker compose start backend
```

### Housekeeping
```bash
make logs     # follow logs
make down     # stop (data kept in the docker volumes)
make reset    # stop and wipe the database and all files (re-seeds synthetic data on next `make up`)
```

### Moving to PostgreSQL
`make up` does this by itself: on every start the backend copies whatever is in `/data` and not yet in the database. By
hand, or without Docker:
```bash
make import ARGS=--dry-run        # docker: say what would be copied, change nothing
make import                       # docker: copy it
DATABASE_URL=postgresql://user:password@localhost:5432/brandlens make import-local     # local backend/data
```
- The files are only read, never changed or deleted. Keep them until you have checked the result.
- Each run is read back and compared with the file before it counts as copied, so old runs still verify.
- Running it again adds only what is new. A brand you deleted since does not come back.
- A damaged file or line is reported as `PROBLEM` and left out; everything else is copied.
- Runs made in PostgreSQL are not written back to the files. Without `DATABASE_URL` you see the files as they were.

### Upgrading old snapshot history (one-time)
This is about the file store. The PostgreSQL import does the same split as it copies.

Snapshot lines no longer inline every raw LLM answer: each run's answers live in
`DATA_DIR/tracking/<brand_key>/<run_id>.observations.jsonl`, and `<brand_key>.jsonl` keeps only the
light snapshot (scores, gaps, recommendations, counts). Old history still loads, but the backend logs a
one-line warning at startup until you split it.

**Docker users don't need to do this by hand** — `docker-entrypoint.sh` runs the same script against `$DATA_DIR` on
every container start, before demo seeding, and it's a fast no-op once a volume is already split. It's here for
local (non-Docker) backends, for a `--dry-run` preview, or to run it once on demand without restarting the
container (`make migrate` / `make migrate-local`, below). Stop the backend first if running it locally, so no run
is appended while a file is being rewritten:
```bash
make migrate-local                                                             # local backend/data (or $DATA_DIR)
cd backend && uv run python scripts/migrate_split_observations.py              # equivalent, run directly
uv run python scripts/migrate_split_observations.py --data-dir /path --dry-run  # preview only
make migrate                                                                    # docker: against the running container
docker compose run --rm backend python scripts/migrate_split_observations.py --data-dir /data  # or a one-off container
```
It is idempotent (safe to re-run) and keeps the original file as `<brand_key>.jsonl.bak`.
When sharing runs, copy the whole `tracking/` folder (the per-brand subfolders hold the answers).

## Option 2: Local without Docker (for development)
Requirements: [uv](https://docs.astral.sh/uv/) (`curl -LsSf https://astral.sh/uv/install.sh | sh`) and Node 22.

```bash
cd backend && uv sync
uv run python scripts/run_tracking_loop.py --brand all --providers synthetic   # seed data (no key needed)
uv run python scripts/report.py gajanan_vada_pav
make dev-backend      # terminal 1 → API on :8000
make dev-frontend     # terminal 2 → UI on http://localhost:5173 (proxies /api to :8000)
make test             # the live Gemini smoke test runs only when GEMINI_API_KEY is set
```

## What's real and what's stubbed in this MVP
- **Real**
  - Query-set generation and freezing.
  - Live LLM collection from any configured provider, with retries, `Retry-After` support and a skip for exhausted providers.
  - Deterministic mention detection.
  - Coverage / Prominence / Share of Voice / Composite, with a cluster-bootstrap 95% CI.
  - Deterministic gap detection.
  - Recommendations with counterfactual priority, each traced to a `gap_id` (AC-7).
  - Tracking history in PostgreSQL or files, with daily or weekly runs.
  - The REST API and the dashboard, including background runs with progress and cancel.
- **Synthetic (labelled)**
  - The offline `synthetic` provider generates plausible answers so the pipeline can be demonstrated without keys.
- **Designed, not yet built** (see DESIGN_v1)
  - Web sources, Dev.to distribution and the AC-12 detector validation study.
