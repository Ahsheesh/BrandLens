# Failure Handling

What BrandLens does when something goes wrong, based on the code as of December 2026. It answers the requirements in
[02-srs.md](02-srs.md) (sections 9.2 to 9.9) and acceptance criterion AC-9. Requirements the code does not meet are
listed under [Known gaps](#known-gaps).

## Principles

1. **Keep what was collected.** One failed call, or one failed AI provider, does not discard the others' answers.
2. **Say that data is missing.** An incomplete run is saved as `partial` with the reasons, never shown as complete.
3. **Stop retrying when it cannot help.** Retries are limited, and an exhausted daily quota is not retried at all.
4. **Never publish by accident.** Anything unapproved, or changed since approval, is blocked and logged.
5. **Do not leak secrets.** Error messages are short summaries, not raw provider responses.

## Invalid input

Bad input is rejected before a job is created.

| Situation | Response |
|---|---|
| Missing name, category or city; too many or too long entries | 422, naming the field |
| A brand that lists itself, or the same competitor twice | 422 |
| A brand whose name matches an existing one | 422 |
| No question left that can be scored | 422 when saving questions |
| A provider that is not configured | 422, naming the missing setting but never its value |
| Unknown brand, run, job or campaign | 404 |
| Editing or deleting a pilot brand | 403 |
| Skipping a job that is not running; approving a campaign still being drafted | 409 |

## AI provider failures

Providers run in parallel and each provider's calls run one after another, so one slow provider does not hold up the
others' calls. The code is in `collection/retry.py` and `pipeline/runner.py`.

| Failure | What happens |
|---|---|
| Timeout (30 s for Gemini, 60 s for the others), HTTP 429, 500, 502, 503 or 504 | Up to 4 attempts. Waits start at 2, 4 and 8 seconds, plus up to 25% random extra. A `Retry-After` header replaces the computed wait |
| Daily quota used up, or a 429 asking for a wait over 60 seconds | No retry. The provider is skipped for the rest of the run |
| Any other error, such as a rejected key or a refused connection | No retry. The call counts as failed |
| 3 failed calls in a row | The provider is skipped for the rest of the run |
| No successful answer for 2 minutes while failing or waiting | The provider is skipped automatically |
| User presses **Skip** or **Finish now** | Waiting stops within about half a second; a call already in progress finishes first. Collected answers are kept |
| Provider cannot be started | It is skipped and the others continue |

A skipped provider keeps the answers it already gave.

## How a run ends

| Job status | Meaning | What is saved | What the user can do |
|---|---|---|---|
| `completed` | Every planned scored call succeeded | The full run | Nothing needed |
| `partial` | At least one scored call failed or was skipped | The run, with what is missing | Use it, or run again |
| `failed` | No scored answer was collected, or processing crashed | Nothing | Read the error, then run again |
| `cancelled` | The user cancelled before collection finished | Nothing | Run again |
| `interrupted` | The server stopped during the run | The answers collected so far. About 10 minutes after the last one they are scored and saved as a `partial` run | Wait for the partial run, or run again |

A cancel that arrives after collection has finished is ignored, and the run completes.

**A partial run is not always good enough to compare.** A run counts towards trends and impact checks only if at least
80% of its questions got an answer and at least 70% of its planned calls succeeded. Otherwise it is saved and shown, but
marked inadmissible with the reason. For example, if one of two providers is down, 50% of calls succeed, so the run is
`partial` and inadmissible.

## Failures after collection

| Failure | What happens |
|---|---|
| Recommendations cannot be drafted | The run is saved with its scores and gaps, and `recommendation_status` is `failed`, so the screen does not claim there was nothing to recommend |
| Impact check cannot be updated | The run is already saved and is kept |
| Scoring or gap detection crashes | The job fails. The answers were saved as they arrived, so scoring is tried again from them later |
| Crash while saving | Answers are written before the run's summary line, so a summary never points at answers that were not written |

## Stored data

| Failure | What happens |
|---|---|
| Crash while writing an answers, job, campaign, board or brand file | The new version is written to a temporary file and then swapped in, so the old one stays intact |
| Damaged line in the run history | That line is skipped and the others load |
| Damaged `brands.json` or `schedules.json` | The app reports the damaged file and refuses to change it, so nothing is overwritten |
| Two brands created or edited at the same moment | A lock makes the second wait for the first |
| Damaged file during the PostgreSQL import | It is reported and left out; everything else is copied, and the files are never changed |
| Database unreachable at start | The Docker container stops instead of starting without the stored runs |
| Damaged questions or board file | The default questions, or an empty board, are used |
| Server restart | Queued runs less than 24 hours old start again; a run that was cut off becomes `interrupted`; half-drafted campaigns become `ready` if they have copy, otherwise `failed` |
| Server configured with more than one worker | It refuses to start, because each worker would have its own job queue |

## Repeating runs

| Situation at the due time | What happens |
|---|---|
| Another run of the brand is still going | Skipped, and the page says so. The next due time is unaffected |
| An AI has too few requests left today for the whole run | Skipped before anything is sent, because a run that stops part-way uses up quota and cannot be compared |
| No chosen AI is connected | Skipped |
| The server was off | One run starts when it is back, however many were missed |

## Campaign Studio

**Drafting.** If the AI copywriter fails, template copy is used. If an image provider fails, the next one is tried, and
the last is an offline template. If drafting still fails, the campaign is marked `failed` and can be created again.

**Publishing.** Each channel is attempted separately, so one failure does not stop the others.

| Outcome | When |
|---|---|
| `published` | The platform accepted the post and returned a link or id |
| `exported` | Nothing was sent: a download, a WhatsApp share link, or a channel with no account |
| `failed` | The platform refused, timed out, or returned no post id |
| `blocked` | Not approved, edited since approval, too long, missing admin token, or an expired account |

Every attempt is added to the campaign and to the brand's audit log. The copy and images are kept, so the user can fix
the cause and publish again or export. **Failed posts are never retried automatically**, because a post that timed out
may still have gone through.

## What the user sees, and what is logged

- The Run panel shows each provider's state (running, waiting with a countdown, skipped, done) and its successes and
  failures.
- The saved run records planned, successful and failed calls per provider, and why a provider was skipped.
- Retries and quota problems are written to the server log by reason only. Web addresses in the publishing code's logs
  have their query strings removed, because those can contain tokens.
- The audit log covers campaigns and connected accounts.

## Known gaps

These are required by the SRS or put data at risk, and are not solved yet.

| Gap | Effect |
|---|---|
| A damaged connected-accounts file is also treated as empty | The next account saved replaces the file, so other accounts must be reconnected |
| A failed job is not written to the server log, and the failed stage is not recorded | The job record holds only the error text (SRS 9.7, 9.9) |
| Log lines carry no correlation ID | One run's log lines cannot be picked out reliably (SRS 9.9) |
| Ambiguous brand names are not detected; only exact duplicates are refused | Results can mix two businesses with the same name (SRS 9.3) |
| Refused connections are not retried | A brief network drop can use up the 3-failure limit |

## Evidence

| Behaviour | Tests in `backend/tests/unit/` |
|---|---|
| Retries, waits, quota detection | `collection/test_retry.py` |
| Partial runs, skipping, failed recommendations | `pipeline/test_runner.py` |
| Cancel, restart recovery, single worker | `interface/test_jobs.py` |
| Repeating runs, daily limits, scoring interrupted runs | `orchestration/test_schedules.py` |
| PostgreSQL store, import, damaged files | `db/test_postgres.py`, `brands/test_registry.py` |
| Damaged history lines, admission rules | `tracking/test_store_and_snapshot.py` |
| Approval gate and publish outcomes | `distribution/test_gate.py`, `distribution/test_service.py` |
