# Deploying a live demo

Backend on **Render** (Docker), frontend on **Vercel** (static Vite build). Both are
click-deploy from this GitHub repo — no infra to hand-manage. Railway/Fly alternatives
are noted at the bottom.

## 1. Backend — Render

1. Render dashboard -> **New** -> **Blueprint** -> pick this repo. Render reads
   [`render.yaml`](render.yaml) and creates one web service, `brand-visibility-backend`,
   built from `backend/Dockerfile`.
2. Before/after the first deploy, set these env vars on the service (Render prompts for
   any marked `sync: false` in the Blueprint):
   - Leave **all** provider keys blank for the fully offline synthetic demo, or set any
     one of `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`,
     `ANTHROPIC_API_KEY`, `CUSTOM_LLM_API_KEY` (plus its matching `*_BASE_URL`/`*_MODEL`
     from [`.env.example`](.env.example) if you use `CUSTOM_LLM_*`) to enable real runs.
   - `CORS_ORIGINS` and `CORS_ORIGIN_REGEX` — leave blank. The Vercel frontend reaches the API
     through a same-origin rewrite (step 2), so CORS only matters if you skip that (step 3).
   - `DATA_DIR=/data` and `SEED_DEMO=1` are already set by the Blueprint.
3. Deploy. Render builds the image and calls `/health` to confirm it's up.

**Free plan notes:**
- **Cold starts.** A free service spins down after 15 minutes idle; the next request takes
  ~30–60s to wake it. Fine for a demo, not for a snappy first impression — mention this if
  presenting live.
- **Ephemeral disk.** `/data` is container-local and resets on every deploy or restart.
  `SEED_DEMO=1` reseeds the 3 pilot brands' synthetic snapshots on the next start, so the
  dashboard is never empty, but any run you kick off yourself is lost on restart.
  If you attach a persistent disk that already holds history from before the
  observations split, run `python scripts/migrate_split_observations.py --data-dir /data`
  once from the Render shell (the log warns on startup until you do; see RUNNING.md). The
  commented-out `disk:` block in `render.yaml` adds a persistent volume, but that needs a
  paid plan.

**PostgreSQL (optional).** Set `DATABASE_URL` on the service to keep brands, runs, jobs and schedules in a database, so
they survive restarts even though `/data` does not. Any PostgreSQL works; the app creates its tables on the first start.
- **Render's free database is deleted.** It [expires after 30 days, holds 1 GB and has no backups](https://render.com/docs/free),
  so use it only for a short demo, or pick another host or a paid plan.
- **Not everything moves.** Campaigns, their images and connected accounts stay under `/data` and still need the
  paid disk.
- The URL contains the password. Set it in the dashboard, never in `render.yaml`.
- If the database can't be reached at start, the service stops rather than showing an empty history.

**Repeating runs on the free plan.** A sleeping service can't start a run. The missed one starts when the next visitor
wakes it, so on this plan schedules run late, and only while someone uses the app. For runs on time, use a plan that stays on.

## 2. Frontend — Vercel

The frontend calls the API at the relative path `/api/*` (the default `API_BASE` in
`frontend/src/api/client.ts`). On Vercel, a rewrite in [`frontend/vercel.json`](frontend/vercel.json)
sends `/api/(.*)` to the Render service, so the browser only ever talks to the Vercel origin:
**no CORS setup and no `VITE_API_BASE` needed.** The rewrite sits before the SPA fallback, which
serves `index.html` for deep links like `/app`, `/brands/:key/analysis` or `/providers`.

**The live site is https://brandlens-ten.vercel.app.** Every push to `feat/shopkeeper-ui` that changes `frontend/` updates
it: [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs the Vercel CLI with the `VERCEL_TOKEN` repository
secret. When the token expires, make a new one on Vercel and run `gh secret set VERCEL_TOKEN`. To follow another branch,
change its name in that file (twice).

**The API is not connected yet.** Until it is, `/api/*` answers 404 and only the landing page works. To connect it, add
this as the first entry of `rewrites` in `frontend/vercel.json`, with your own Render URL:

```json
{ "source": "/api/(.*)", "destination": "https://<your-service>.onrender.com/$1" }
```

To deploy to a project of your own instead, set its **Root Directory** to `frontend` (the build command and output folder
come from `vercel.json`) and put its IDs and address in `deploy.yml`.

## 3. CORS (only if you skip the rewrite)

If you'd rather call Render directly from the browser, set **`VITE_API_BASE`** on Vercel to the
Render URL (no trailing slash: requests are built as `` `${VITE_API_BASE}${path}` ``), then on
Render set:
- `CORS_ORIGINS=https://<your-app>.vercel.app` (comma-separate several exact origins).
- `CORS_ORIGIN_REGEX=https://.*\.vercel\.app` (optional) so preview deploys also work.

## 4. Verify

- `https://<render-url>/health` returns `"status": "ok"` (503 if storage is broken).
- `https://<render-url>/docs` loads the Swagger UI.
- `https://<vercel-url>/api/health` returns the same (the rewrite reaches Render).
- The Vercel URL's landing page loads and shows the 3 pilot brands (Gajanan Vada Pav, the
  perfume brand, V.A. Mayekar Opticians) with synthetic demo data — confirms the frontend
  reached the backend. The first load after Render has idled can take ~30s; the app shows a
  "waking the server up" notice meanwhile.

## 5. Campaign Studio in production

Three more settings matter once someone actually approves and publishes a campaign from the deployed app, on top
of the provider keys from step 1 (all documented in `.env.example` and [docs/CHANNEL_SETUP.md](docs/CHANNEL_SETUP.md)):

- `ADMIN_TOKEN` — the **demo lock** (header `X-Admin-Token`). `render.yaml` generates one, so a public deploy is
  locked by default: visitors can browse and run practice (synthetic) checks, but these need the token, which the
  app asks for once per browser tab:
  - checks with a real AI (they spend your free quota), and stopping or skipping one;
  - campaign drafting and image regeneration when a hosted model (Gemini/Groq/Cloudflare) is keyed;
  - deleting a brand, and editing or resetting the sample brands' questions;
  - approving, publishing or deleting campaigns, and connecting accounts.

  Read the generated value under *Environment* in the Render dashboard. Unset (local single-user installs), nothing
  is locked and publishing is limited to the sandbox, export-pack and WhatsApp-share channels.
- `SECRET_KEY` — any long random string (`render.yaml` generates one); it encrypts stored platform tokens and
  signs OAuth state. Changing it makes already-connected accounts unreadable.
- `PUBLIC_BASE_URL` — the public origin serving `GET /media/<campaign_id>/<file>` (generated campaign images).
  Instagram fetches that URL itself, so it has to be reachable from Meta's servers. On Render this is simply your
  Render service's own URL, e.g. `PUBLIC_BASE_URL=https://brand-visibility-backend.onrender.com`.

For a local demo instead of a hosted one, `docker-compose.yml` has a commented-out `cloudflared` service that gives
`PUBLIC_BASE_URL` a real public hostname without deploying anywhere — see the comment above it for setup.

For a link that lasts only while you are showing something, `make share` needs no file edits or account
([RUNNING.md](RUNNING.md), "Sharing a temporary link").

## 6. A temporary AWS server (optional, not applied)

`infra/aws/` is Terraform for one small server running the Docker Compose setup over HTTPS. **It has never been
applied**: it passes `terraform validate`, nothing more.

**Applying it costs money** (the server, its disk and its public IPv4 address are billed while they exist), so it needs
the owner's OK first. Check the current prices in the AWS calculator.

- The firewall lets in ports **80 and 443** only. There is no SSH and no key pair; a shell is opened through AWS
  Session Manager.
- Run Terraform from your own computer with your own credentials (`aws configure sso` or similar). **Never put AWS
  keys in this repository or in GitHub**; there is no deploy workflow.
- The admin token and encryption key are generated on the server, so they are not in Terraform's state. State and
  `.tfvars` files are git-ignored.
- You need a domain name, so that the admin token is never sent over plain HTTP.
- It deletes itself after `lifetime_hours` (24 by default). Its public address stays reserved, and billed, until you
  run `terraform destroy`.
- Its data is on the server's disk and goes with it. Changing any variable also replaces the server.

```bash
cd infra/aws
terraform init
terraform plan  -var domain_name=demo.example.com -var repo_url=https://github.com/<owner>/<repo> -var git_ref=<commit>
# Only with the owner's OK, because it costs money:
terraform apply -var domain_name=demo.example.com -var repo_url=https://github.com/<owner>/<repo> -var git_ref=<commit>
terraform destroy -var domain_name=demo.example.com -var repo_url=https://github.com/<owner>/<repo> -var git_ref=<commit>
```

1. After `apply`, point the domain's DNS A record at `public_ip`. The server takes several minutes to build the app.
2. Open a shell with the `shell` output's command. `sudo grep ADMIN_TOKEN /opt/brandlens/.env.local` shows the token.
   Add provider keys to the same file, then in `/opt/brandlens` run
   `sudo docker compose -f docker-compose.yml -f infra/aws/compose.server.yml up -d`.
3. If something is wrong: `sudo cat /var/log/cloud-init-output.log`.
4. `terraform destroy` when you are done.

The same caution as for a shared link applies: without the token, visitors can still see everything, add and edit
businesses and run practice checks.

## Alternatives to Render/Vercel

- **Railway or Fly.io** instead of Render: both can build `backend/Dockerfile` directly
  (Railway: "Deploy from GitHub", it auto-detects the Dockerfile; Fly: `fly launch` in
  `backend/`, then `fly deploy`). Set the same env vars as above; both platforms also
  inject `$PORT`, which the Dockerfile already reads (`${PORT:-8000}`).
- Any static host works for the frontend in place of Vercel (Netlify, GitHub Pages, Render
  static sites) as long as it builds `frontend/` with `npm run build`, serves `frontend/dist`,
  rewrites unknown paths to `index.html` for the SPA routes, and sets `VITE_API_BASE`.

## Run exactly one backend worker

Runs, the scheduler and live job progress all live in the API process (`app/interface/jobs.py`,
`app/orchestration/scheduler.py`), so the API must run as a single worker. Job records are stored, a queued run
starts again after a restart, and one that was cut off is scored from its saved answers; but a second worker could not
show, skip or cancel the first one's runs. During a deploy the old and new process may overlap: with PostgreSQL each
queued run and due schedule is claimed by one of them only. The backend
refuses to start when `WEB_CONCURRENCY` or `UVICORN_WORKERS` is greater than 1 — don't pass
`--workers N` to uvicorn.
