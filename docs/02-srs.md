
## Functional Requirements

#### Data Collection
- The system shall accept a brand name, identity, or target profile as input.
- The system shall support queries across multiple AI systems and search sources.
- The system shall collect source outputs, citations, and relevant metadata.
- The system shall store raw observations for later inspection.
#### Analysis
- The system shall normalize collected data into a consistent internal format.
- The system shall detect brand mentions, competitor mentions, positioning themes, sentiment, and recurring patterns.
- The system shall compare the target brand with selected competitors.
- The system shall identify user-need, product, and marketing gaps.
- The system shall produce an explainable analysis summary.
#### Recommendation
- The system shall generate prioritized actions based on detected gaps.
- The system shall support different recommendation types, such as content, messaging, distribution, and visibility actions.
- The system shall preserve the reasoning behind each recommendation.
#### Distribution
- The system shall prepare content for supported social or publishing channels.
- The system shall require approval before any external publishing action where needed.
- The system shall log every distribution event.
#### Tracking
- The system shall rerun analyses on demand or on a schedule.
- The system shall compare current results against historical results.
- The system shall show whether visibility is improving, declining, or stable.
#### Administration
- The system shall allow configuration of provider keys, schedules, and analysis settings.
- The system shall support manual reprocessing and retry of failed jobs.
- The system shall maintain audit logs for key actions. 

## Non-Functional Requirements

- The system shall handle partial provider failure without collapsing the full workflow.
- The system shall degrade gracefully when some sources are unavailable.
- The system should allow new providers and channels to be added without major redesign.
- Sensitive information about brand shall not be exposed in the frontend or logs.
- The system shall expose logs for each workflow stage.
- The system shall expose metrics for failures, latency, retries, and success rates.
- The system shall make it possible to inspect why a recommendation was generated.
- The system shall preserve enough evidence to justify conclusions later.


## User Interaction Flow
#### User Interaction Principles
- The system shall guide users through analysis, review, recommendation, and distribution in a clear sequence.
- The system shall keep long-running tasks visible to the user.
- The system shall allow users to review evidence before accepting recommendations or publishing content.

#### Brand Setup
- User enters brand name or identity.
- User optionally enters description, audience, product details, and competitors.
- System validates input and creates a brand record.
- System confirms setup and offers to begin analysis.
#### Analysis Run
- User starts a new analysis.
- System creates an analysis job.
- System displays progress.
- System stores results as they arrive.
- System presents a summary of all analysis steps with evidence and status.
#### Competitor Comparison
- User selects competitors.
- System compares results across supported sources.
- System displays relative visibility and standing.
- User can inspect source-level evidence.
#### Recommendation Review
- System generates recommendations.
- User reviews recommendation list and reasoning.
- User approves, rejects, or saves recommendations for later.
- System records the decision.
#### Content Distribution
- User selects a recommendation or content draft.
- User chooses a channel.
- System prepares the content.
- User approves publishing if required.
- System publishes or exports the content and records the result.
#### Tracking and Monitoring
- User schedules recurring analysis or tracking.
- System runs jobs on schedule.
- System stores historical outcomes.
- User compares trends over time.


## Acceptance Criteria
### 10.1 Brand Analysis

Requirement: The system shall accept a brand name, identity, or target profile as input.
Acceptance Criteria:

The system accepts valid brand input.
The system creates a brand record or analysis context.
The system rejects invalid or empty input with a clear error.

### 10.2 Multi-Source Data Collection

Requirement: The system shall support queries across multiple AI systems and search sources.
Acceptance Criteria:

The system can query at least the configured supported providers.
The system stores each provider response separately.
The system records provider name, timestamp, and query context.

### 10.3 Raw Observation Storage

Requirement: The system shall store raw observations for later inspection.
Acceptance Criteria:

Raw outputs remain retrievable after ingestion.
Raw observations include source metadata.
Raw observations are separated from derived analysis data.

### 10.5 Gap Identification

Requirement: The system shall identify user-need, product, and marketing gaps.
Acceptance Criteria:

The system produces gap items from observed data.
Each gap includes supporting evidence.
The system distinguishes observed facts from inferred interpretations.


### 10.8 Visibility Tracking

Requirement: The system shall rerun analyses on demand or on a schedule.
Acceptance Criteria:

The system can run analyses manually.
The system logs distribution attempts and outcomes.
The system stores historical runs and compares trends.

### 10.9 Failure Handling

Requirement: The system shall handle partial provider failure without collapsing the full workflow.
Acceptance Criteria:

One provider failure does not invalidate the entire analysis job.
Partial results are preserved.
The failure is visible in logs and job status.

###  General Error Handling Principles
The system shall detect and report errors at the smallest practical workflow stage.
The system shall preserve partial results whenever possible instead of discarding an entire run.
The system shall distinguish between user input errors, provider failures, and internal processing failures.
The system shall return clear, actionable error messages to the user.
The system shall log all errors with sufficient context for debugging and audit purposes.
#### 9.2 Incomplete or Invalid Input
If required input is missing, the system shall reject the request and indicate which fields are incomplete.
If a brand name or profile is too vague to analyze, the system shall request additional context before starting the analysis.
If competitor input is missing where required, the system shall proceed only when competitor comparison is optional, otherwise reject the request.
If user input is malformed or exceeds supported limits, the system shall return a validation error without creating a job.
#### 9.3 Ambiguous Brand Identity
If multiple brands match the same name, the system shall flag the ambiguity before analysis proceeds.
The system shall request disambiguating information such as domain, description, category, location, or competitor context.
If ambiguity cannot be resolved automatically, the system shall stop the analysis rather than producing misleading results.
The system shall record the ambiguity event in logs and audit records.
#### 9.4 External Provider Failure
If one AI or search provider fails during analysis, the system shall continue with the remaining available providers where possible.
The system shall mark the job as partial or degraded rather than failed entirely when useful results are still produced.
The system shall retry transient provider failures within configured limits.
If a provider repeatedly fails, the system shall stop retrying after the retry limit is reached and record the failure reason.
The system shall preserve all successful provider outputs even if some providers fail.
#### 9.5 Rate Limiting and Quota Exhaustion
If a provider rate limit is reached, the system shall detect the condition and back off or retry according to configuration.
If the provider quota is exhausted, the system shall stop further calls to that provider for the current run.
The system shall surface quota exhaustion in the job status and logs.
The system shall avoid uncontrolled retry loops when quotas are unavailable.
#### 9.6 Distribution and Publishing Failure
If content approval is required and not granted, the system shall not publish externally.
If a publishing target is unavailable or rejects the request, the system shall record the failure and preserve the generated content.
If one distribution channel fails, the system shall not assume all channels failed.
The system shall allow the user to retry or export the content manually where supported.
The system shall log the publishing attempt, response, and final outcome.
#### 9.7 Internal Processing Failure
If normalization, extraction, recommendation generation, or tracking fails mid-run, the system shall preserve all completed intermediate data.
The system shall mark the failed stage explicitly in the job record.
The system shall allow operators to reprocess the job from a valid checkpoint where supported.
The system shall not silently overwrite previously valid results with incomplete data.
#### 9.8 User-Facing Failure Behavior
The system shall show failed, partial, queued, running, and completed states clearly in the UI.
The system shall indicate whether the failure is recoverable.
The system shall show whether the user can retry, edit input, or wait for a provider recovery.
The system shall expose a job-level summary of what succeeded and what failed.
#### 9.9 Logging and Audit Requirements
Each error shall be logged with a timestamp, workflow stage, correlation ID, and relevant provider or job identifier.
Sensitive data shall not be written to logs.
Audit logs shall record administrative actions, approval events, retries, and publishing attempts.
Error logs shall be sufficient to reconstruct the failure path without exposing secrets.


## External requirements
- Consistent and complete web interface
- Display job status, results, evidence, errors, and historical trends.
- Support multiple LLM providers through a common provider interface.
- Provide structured APIs for managing brands, analysis jobs, results, recommendations, distribution, and tracking.
- Normalize different sources into a common internal representation.
- Apply timeouts and bounded retries to external requests.
- Preserve successful results when individual providers fail.

## Data requirements (ER diagram and entities)

This section describes the data the system holds today. With `DATABASE_URL` set, the entities that have a table below are
in PostgreSQL and the rest are files under `DATA_DIR`; without it, everything is a file. The tables hold whole records as
JSON rather than the normalised design in [DESIGN_v1.md §2](../DESIGN_v1.md#2-data-model) (decision 13 there says why).

### ER diagram

```mermaid
erDiagram
    BRAND ||--o{ COMPETITOR : tracks
    BRAND ||--o| QUESTION_SET : customises
    BRAND ||--o{ JOB : requests
    BRAND ||--o{ RUN : has
    BRAND ||--o| SCHEDULE : repeats
    RUN |o--o{ AI_REQUEST : sends
    BRAND ||--o{ BOARD_CARD : organises
    BRAND ||--o{ CAMPAIGN : owns
    BRAND ||--o{ IMPACT_ENTRY : records
    BRAND ||--o{ CONNECTED_ACCOUNT : connects
    BRAND ||--o{ AUDIT_ENTRY : logs
    JOB |o--o| RUN : produces
    RUN ||--|{ OBSERVATION : contains
    OBSERVATION ||--o{ MENTION : names
    RUN ||--o{ GAP : reveals
    GAP ||--o{ RECOMMENDATION : justifies
    RECOMMENDATION ||--o{ CAMPAIGN : becomes
    CAMPAIGN ||--o{ VARIANT : has
    CAMPAIGN ||--o{ ASSET : has
    CAMPAIGN ||--o{ DELIVERABLE : has
    CAMPAIGN ||--o{ DISTRIBUTION_EVENT : attempts
    IMPACT_ENTRY ||--o{ EVALUATION : "is checked by"

    BRAND {
        string brand_key PK
        string name
        string category
        list cities
        list aliases
    }
    RUN {
        uuid run_id PK
        string brand_key FK
        string status
        string data_origin
        string comparability_key
        object analysis_result
        object metrics_v2
        object admission
    }
    OBSERVATION {
        string observation_id PK "unique within a run"
        string query_id
        string provider_id
        string model_version
        string response_text
        bool scored
    }
    MENTION {
        string entity_id
        int rank
        int char_start
        int char_end
    }
    GAP {
        string gap_id PK "same gap, same id in every run"
        string gap_type
        list evidence_refs
        object detail
    }
    RECOMMENDATION {
        string recommendation_id PK
        string gap_id FK "never empty"
        string action
        float priority
        float confidence
    }
    CAMPAIGN {
        string campaign_id PK
        string recommendation_id FK
        string gap_id FK
        string status
    }
    DISTRIBUTION_EVENT {
        string event_id PK
        string channel
        string outcome
        string content_hash
    }
    IMPACT_ENTRY {
        string ledger_id PK
        string pre_run_id FK
        string suggestion_key
        object prediction
    }
```

### Entities and where they are stored

| Entity | What it is | File in `DATA_DIR` | PostgreSQL table |
|---|---|---|---|
| Brand, Competitor | Name, category, cities, audiences, aliases and up to 10 competitors | `brands.json` (the 3 pilot brands are defined in code) | `brands` |
| Question set | The customer's edited questions; no file means the template defaults | `questions/<brand>.json` | `brand_documents` |
| Confirmed facts, Rival choices | What the owner confirmed about the business, and which suggested rivals they track or dismissed | `facts/<brand>.json`, `rivals/<brand>.json` | `brand_documents` |
| Job | One queued or running task, with its progress and error | `jobs/<job_id>.json` (last 100 finished) | `jobs` |
| Run | One completed measurement: scores, intervals, gaps, recommendations and every setting used | `tracking/<brand>.jsonl`, one line per run | `runs` |
| Observation, Mention | One AI answer in full, and the tracked names found in it with their positions | `tracking/<brand>/<run_id>.observations.jsonl` | `observations` |
| Gap, Recommendation | A detected weakness with its evidence, and the actions suggested for it | inside the run | inside `runs` |
| Board card | The column a recommendation has been moved to | `boards/<brand>.json` | `brand_documents` |
| Campaign, Variant, Asset, Deliverable, Distribution event | Drafted copy and images, the approval, and every publish attempt | `campaigns/<brand>/<campaign_id>.json`, images in `media/<campaign_id>/` | file only |
| Impact entry, Evaluation | A completed action, the gain predicted at that moment, and each later check | `impact/<brand>.jsonl` | `impact_events` |
| Connected account | A brand's social account; tokens are encrypted | `accounts/<brand>.json` | file only |
| Audit entry | Who created, edited, approved, published or deleted what | `audit/<brand>.jsonl` | file only |
| Schedule | How often a brand is measured again, with which AIs, and when next | `schedules.json` | `schedules` |
| AI request | Model version, time, tokens, list price and error of one request to an AI; never the key or the text | `calls/<year-month>.jsonl` | `llm_calls` |
| Unfinished run | Answers saved while a run is still collecting | `collecting/<brand>/<run_id>.jsonl` | `journal` |

`metrics/<brand>/` (table `run_metrics`) caches scores recalculated under a newer metric version, beside the originals,
which never change. It can be deleted and is rebuilt on read.

### Data rules

- Every recommendation shall carry a non-empty `gap_id`, and a campaign shall not be created without one (AC-7).
- Every gap shall list the observations that support it.
- Raw answers shall be stored separately from the scores derived from them (AC-4).
- Scores, gaps and recommendations shall use only observations with `scored = true`, meaning the question does not name
  the brand. Brand-named questions are off by default; when a customer enables one, its answers are kept as evidence
  only.
- Run history shall be append-only. Recalculated scores go to the cache and never replace the stored run.
- A run shall store its questions' hash, sampling settings, model versions, alias table, thresholds and random seed, so
  its numbers can be recomputed from the stored answers.
- A run containing any synthetic answer shall be labelled `synthetic`, never `live`.
- `brand_key` shall not change when a brand is renamed, because stored runs refer to it.

### Retention, deletion and privacy

- Runs are kept until the brand is deleted. Nothing expires automatically except finished jobs beyond the latest 100.
- Deleting a brand removes its runs, answers, questions, board, impact entries, campaigns, images, accounts and audit
  log. Its job records remain until they are pruned. Pilot brands cannot be deleted.
- Provider keys are read from environment variables and are never written to `DATA_DIR`. Social account tokens are
  stored only when `SECRET_KEY` is set, and are encrypted with it.
- The system stores business facts and AI answers. It does not collect customer or visitor data.
