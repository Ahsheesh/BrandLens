# Metrics v2: measuring AI visibility honestly, comparably and reproducibly

This document is the methodology for the second version of the analysis and recommendation metrics.
It explains:

- what was wrong with v1, using the project's own live data;
- what replaced it, and why;
- how to tell whether an action worked;
- how anyone can re-check every number.

The code is the source of truth. File references are given in each section.

**Current metric version: v2.1** (22 Dec 2026). §11 lists what changed from v2.0, why, and by how much. Stored v2.0
runs keep their numbers and are still verified with the v2.0 formulas.

All numbers below come from the live runs stored for the Gajanan Vada Pav pilot (25–30 Sep 2026): Gemini 3.1
Flash Lite and Groq `gpt-oss-120b`, 17 scored questions, 3 samples. They were recomputed with
`scripts/rescore_history.py` and `scripts/verify_bundle.py`.

---

## 1. Why v1 had to change

### 1.1 The headline overstated small brands

v1 composite = 0.4 · Coverage + 0.3 · Prominence + 0.3 · Share of Voice. It had two design choices that interact badly:

- **Prominence was conditional on being mentioned.** It averaged list position over the answers that named the brand.
  With 4 mentions, it is an average of 4 numbers.
- **Missing parts were renormalised away.** With 0 mentions, prominence is undefined and the weights are rescaled
  over coverage alone. So the score jumps from 0 to roughly 40–60 as soon as one answer names the brand near the top.

On the latest live run (`33293934`):

| | v1 | what it means |
|---|---|---|
| Coverage | 0.039 | named in 4 of 102 answers |
| Prominence | 0.525 | average band of those 4 answers |
| Share of voice | 0.071 | |
| **Composite** | **19.5 (CI 0–24.8)** | ~81% of it comes from prominence measured on 4 answers |

A brand named in 4% of answers reads as "about a fifth of the way to the top". The interval spans most of the
"rarely" and "sometimes" bands, so it can't separate anything. All five live runs scored 19–29 on v1.

### 1.2 Rank only counted tracked competitors

v1's rank was the order of first mention among the *tracked* entities. Consider an answer that lists six shops where
the brand is the only one tracked. The brand got "sole option" (1.0), even if it was sixth. Real answers name many
untracked places ("Shree Samarth", "Anand", "Dheeraj"), so this inflated every rank.

Questions that name a competitor ("alternatives to Ashok Vada Pav") also handed that competitor a first place. About 5
of Ashok's 28 "ranked first" answers came from such questions.

### 1.3 Share of voice and prominence depended on the competitor list

Adding or removing a competitor changed the brand's own score. So numbers could not be compared across setups, and
the comparability key had to change with every edit to the list.

### 1.4 Recommendation gains were simulated, not measured

v1 estimated a gain by *pretending* the gap closed: insert the brand at rank 3 in half the answers that omit it, then
re-score the composite. For the latest run this produced **"+44 points"** for a directory listing.

- Confidence was `min(1, evidence/10)`, which rises with sample size whether or not the gap was clear-cut.
- Both actions suggested for a gap got the same gain.

### 1.5 "Did it work?" could not fire

The "since your campaign" card was a raw score difference with no noise check. It ran in the browser only, and only for
the newest campaign. It also required an identical comparability key, which covers the questions, sampling, model
versions and aliases. The five live runs had **four different keys**: one run used one provider, a provider failed in
another, and questions were edited. So no two runs were ever "comparable".

### 1.6 Results could not be reproduced exactly

- The scorer's bootstrap fell back to an unseeded RNG.
- The seed, iteration count, gap thresholds and alias table were not stored with the run.
- There was no export and no verifier.

---

## 2. Design principles for v2

1. **Unconditional.** An answer that doesn't name you counts as 0, so the score can't be inflated by a few lucky
   mentions.
2. **Read the answer as a customer does.** Position means position in the answer's list of options, untracked
   options included.
3. **Compare like with like.** Compare runs on what they have in common, instead of requiring them to be identical.
4. **Say how sure we are, in plain words.** Every number carries an interval. Every change carries the smallest change
   that could have been detected. Small samples say "too little to compare" instead of guessing.
5. **Never claim cause.** Verdicts say "rose after", not "worked". Robustness checks are reported next to the
   estimate, never silently folded in.
6. **Reproducible bit for bit.** Every knob is stored with the run. Re-running the pure functions on the stored answers
   gives identical numbers.

---

## 3. List placement (`backend/src/app/analysis/list_parser.py`)

Assistants answer in markdown. The parser finds the answer's *items*:

- headings;
- numbered and bulleted list items;
- table data rows (the header row is dropped);
- header cells after the first column, because comparison tables put options in columns.

Each item has a **lead**, the part that names the option:

- **Heading:** the heading text.
- **List item:** the leading **bold** or *italic* label. When that label ends in ":" and an emphasised name follows,
  the lead extends over the name (`**Thane:** *Gajanan Vada Pav*`). Otherwise the lead is the first line up to ":" or
  a spaced dash.
- **Table row:** the first cell, plus every emphasised span in the row.

An item's **slot** is its position among items of the same kind (same heading level, list depth, or table row) in
reading order. That is how many options of that kind a reader passes before reaching it. Explicit numbers are
ignored, so lazy or restarted numbering ("1. 1. 1.") can't create ties.

| placement | when | weight |
|---|---|---|
| listed at slot *s* | the name is in an item's lead | `1/log2(1+s)`, slot capped at 10 |
| unlisted | the answer has a list, but the name only appears in an intro, another option's description or a tip | 0.2 |
| prose | the answer has fewer than 2 option items | 0.5 (v2.0: weight of its order among tracked names) |
| passing | inside parentheses | × 0.25 |
| absent | | 0 |

An entity named in the *question* is excluded from that question's answers for that entity.

The weights are frozen as a 6-decimal table: 1, 0.631, 0.5, 0.431, 0.387, 0.356, 0.333, 0.315, 0.301, 0.289. That
keeps them identical on every platform.

**Behaviour on the live data:**

- All 169 Gemini answers were structured.
- 201 of 221 Groq answers were structured.
- The remaining 20 Groq answers were clarifying questions ("which city?") or refusals. They have no options, and the
  *answer rate* (§4) reports them.
- Real answers are used as test fixtures in `backend/tests/fixtures/answers/`. For example, in a Gemini answer with
  category headings and bulleted options, Gajanan is correctly read as the 9th option (v1 said rank 6).

---

## 4. The Visibility Index and related metrics (`backend/src/app/analysis/visibility.py`)

**Visibility Index** VI(e) = 100 × mean weight over the scored (unprompted) answers.

- **100** = named first in every answer. **0** = never named.
- It is monotone: being named more often, or higher, never lowers it.
- It decomposes as VI = 100 × presence × mean weight when named. That answers PRD §11.6's "which component drove
  the change".

| metric | definition | shown in |
|---|---|---|
| **Visibility Index** | as above, with a 95% interval | headline |
| **Market position** | your rank by VI among you and the tracked competitors, with a bootstrap rank interval ("#5–#6 of 6" unless ≥ 80% of resamples agree) | default view |
| **Question reach** | questions where you were named at all / in at least half of that question's answers ("reliably") | default view |
| **Leader in counts** | "Ashok Vada Pav is named in 36 answers, you in 4" (counts, not ratios of tiny numbers) | default view |
| Share of recommendations | your VI / sum of all tracked VIs (sums to 100% across them) | Analytical |
| Head-to-head | per competitor, answers where you are placed above it vs below it (ties not counted) | Analytical |
| Per AI, per question type | VI on each provider's / intent's answers | Analytical |
| Answer rate | share of answers that offered options at all | Analytical |
| MDE (design) | smallest change a rerun of the same questions and models could detect (within-run noise only, optimistic); none when never named | Analytical |
| Legacy composite | v1, kept for comparison | Analytical |

The rating word comes from the **low end** of the interval, on VI bands:

| VI | rating |
|---|---|
| ≥ 40 | top choice |
| ≥ 20 | often recommended |
| ≥ 8 | sometimes recommended |
| below 8 | rarely recommended |

The category leader in the pilot (Ashok) sits at 26–30.

**Uncertainty.** A seeded cluster bootstrap over questions: 1000 resamples, with the seed derived from (base seed,
run id). It resamples questions, not answers, because answers to the same question are correlated (DESIGN §6.1).

- `low_information` is set when you are named in fewer than 3 questions.
- The interval is the wider of that bootstrap and a Student-t interval over questions, and its upper end is at least
  the upper 95% Wilson bound on the share of questions naming you × your average VI in those (v2.1).
- When you are never named, the bootstrap collapses to [0, 0]. The interval is then [0, 300/Q] (rule of three).
- It is approximate: in simulations with 17 questions it held the true value 91–92% of the time (v2.0: 86–88%).

**Cells.** Everything is aggregated into one cell per (question, provider, model version). A cell holds per-entity
sums of weight, weight², times named, and times first, plus head-to-head counts. Cells are stored with the snapshot,
so comparisons, trends and impact checks need only the light snapshot records.

### 4.1 The same run under v1 and v2

`scripts/rescore_history.py --brand gajanan_vada_pav`:

| run | v1 composite | VI (95% interval) | named | position | questions reached | vs previous run (matched) |
|---|---|---|---|---|---|---|
| 30914086 (Groq only) | 20.3 | 0.6 (0.0–1.9) | 1/59 | 2/6 | 1/17 | — |
| 8dd474ba | 22.5 | 3.3 (0.8–6.7) | 8/111 | 6/6 | 5/17 | no detectable change (Δ −0.7, MDE 1.8, overlap 50%) |
| 10d17478 | 19.1 | 2.6 (0.4–5.5) | 6/102 | 6/6 | 4/17 | no detectable change (Δ −0.4, MDE 2.8, overlap 100%) |
| ea18f6a2 (partial) | 29.0 | 5.1 (0.0–13.6) | 2/16 | 6/6 | 1/3 | insufficient data (overlap 18%) |
| 33293934 | 19.5 | 2.1 (0.0–4.9) | 4/102 | 6/6 | 3/17 | insufficient data vs the partial run |

The competitors on the latest run: Ashok 26.5, Jumbo King 15.2, Goli 11.1, Graduate 8.8, Aaram 3.5, Gajanan 2.1.

### 4.2 Does the weighting choice matter?

On the latest run, the order is the same under every weighting tried:

| weights | order (VI) | Gajanan's position |
|---|---|---|
| DCG (chosen) | Ashok 26.5 > Jumbo King 15.2 > Goli 11.1 > Graduate 8.8 > Aaram 3.5 > Gajanan 2.1 | 6 |
| 1/slot | Ashok 24.6 > Jumbo King 12.4 > Goli 7.5 > Graduate 6.0 > Aaram 2.6 > Gajanan 1.6 | 6 |
| v1 bands as slot weights | Ashok 24.7 > Jumbo King 13.1 > Goli 9.7 > Graduate 9.1 > Aaram 3.8 > Gajanan 2.1 | 6 |
| plain presence | Ashok 37.5 > Jumbo King 28.4 > Goli 25.5 > Graduate 19.8 > Aaram 6.2 > Gajanan 3.9 | 6 |

The conclusions don't hinge on the weights. DCG was chosen because:

- It is the standard position discount in ranking evaluation.
- It falls off gently. A 3rd place is worth half a 1st, not a third.

---

## 5. Comparing runs (`backend/src/app/analysis/matching.py`, `trend.py`)

Two runs are compared on their **matched cells**: the same question (by normalised text), provider and model version.
Each matched question gives one paired difference, VI_after(q) − VI_before(q). The change is the mean of these.

- **Interval:** the wider of a Student-t interval (Q−1 degrees of freedom) and a percentile bootstrap. With 4–17
  questions the bootstrap alone undercovers, and the t interval alone assumes normality.
- **MDE** = 1.2 × (t₉₇.₅ + t₈₀) × sd(differences) / √Q, with Q−1 degrees of freedom. This is the smallest true change
  detected about 80% of the time at the 5% level. The 1.2 is calibrated by simulation: the test uses the wider of two
  intervals, and a real rise makes answers more variable.

| verdict | rule |
|---|---|
| rose after / fell after | 95% interval excludes 0 |
| leaning up / leaning down, could be chance | only the 80% interval excludes 0 (an unchanged brand gets this about 1 time in 6) |
| no clear change | neither excludes 0 |
| not named before or after | named in neither run: interval ±300/Q, no MDE |
| too little to compare | fewer than 4 matched questions, or under 50% of cells matched |

**Trend.**

- For 2–3 runs it is the matched comparison of the last two admissible runs.
- For 4+ runs it is the average per-question slope over the trailing runs whose cells overlap the latest by at least
  70%. Its interval is the wider of one over questions and one over runs, so a jump that hits every question at once
  (a model change) does not pass for a trend.
- The chart breaks its line where consecutive runs overlap by less than 70%.

**Error rates** (`tests/unit/analysis/test_matching.py`):

- **Simulated A/A test** (300 pairs of runs of an unchanged brand, 17 questions × 2 AIs × 3 samples): "rose" or
  "fell" fired 21 times, a **7% false-alarm rate** against the nominal 5%. "Probably up/down" fired 50 times (17%,
  nominal 15%: the 20% outside the 80% interval, less the 5% that get a clear verdict).
- **Power:** a real lift equal to the reported MDE was detected in 77–84% of 800 trials each, for 6 to 33 questions.
- **Real A/A pair:** runs `8dd474ba` → `10d17478` had no action between them. Overlap was 100% and the verdict
  "no detectable change" (Δ −0.4 VI, MDE 2.8).

---

## 6. Recommendations (`backend/src/app/recommendation/opportunity.py`, `engine.py`)

The deterministic gap rules (DESIGN §5.2) and every `gap_id` (AC-7) are unchanged. What changed is how a
recommendation is valued:

- **Opportunity** (VI points) = (answers in the gap's scope / all answers) × max(0, target − you).
  - The target is the median VI of all tracked competitors over that scope, absences counted as 0. For a competitive
    gap, it is that competitor's VI.
  - It reads as: "matching the typical competitor here would add this much to your overall index". It is measured
    from the answers, not simulated.
- **Expected gain** = opportunity × the action's **uptake prior**, the share of the gap the action is assumed to close.
  These are documented assumptions:

| action | prior | | action | prior |
|---|---|---|---|---|
| pitch to "best of" lists | 0.30 | | use-case page | 0.15 |
| review coverage | 0.30 | | FAQ page | 0.15 |
| directory listing | 0.25 | | attribute claim | 0.15 |
| comparison page | 0.20 | | community answers, video | 0.10 |

  Third-party sources are weighted above own-site content because the assistants answer from their training data and
  the sources it was built from.
- **Confidence** = how stable the finding is: the share of 500 seeded bootstrap resamples (over the gap's questions) in
  which the gap rule itself still fires. It is not the probability that the gap is real.
- **Priority** = expected gain × confidence / effort.
- **below_mde** is set when the expected gain is smaller than the reference MDE. The reference MDE comes from the
  matched comparison with the previous comparable run, so it includes real run-to-run drift; without one, the design
  MDE is used. The card then says "a small gain, too small to confirm with one more check".

On the latest live run:

- The top recommendation (a directory listing for the overall presence gap) is **+2.2 VI points** (v2.0 said +4.6, v1 +44).
  - The typical competitor scores 11.1 on those answers and Gajanan 2.1.
  - Opportunity 9.0 × 25% uptake.
- Most other recommendations fall below the MDE. That is the honest answer for a brand this small, measured on
  17 questions.

**Learning.** As the impact ledger (§7) accumulates settled outcomes, `calibrated_priors` updates each prior. An
action's measured uptake (total measured change ÷ total opportunity, falls included) is shrunk towards the prior, which
counts as 3 pseudo-observations, and the result is limited to [0, 1]. Outcomes with a reused baseline, and predictions
made under another metric version, are left out. The next run's recommendations use the updated priors, and the priors used are stored with the run.

### 6.1 Truth Check (`backend/src/app/analysis/truth_check.py`)

Stored answers that mention the brand are compared with facts the owner confirmed, by fixed rules and with no AI call.
Each answer is *right*, *wrong*, *unclear* or silent on each fact.

- **Wrong share** = wrong / (wrong + right). Silent and unclear answers are left out of the denominator, because an
  answer that says nothing about the price does not agree with it.
- **Interval**: 95% Wilson. Its n is the number of independent readings (question × AI) that state the fact, not the
  number of answers, because repeated samples of one question mostly repeat each other. This is deliberately cautious.
- **Gap**: a `representation` gap needs at least 3 brand-named answers that state the fact and a wrong share of at least
  50%. This replaces the v1 rule, which no run ever fed.
- **Confidence** of its recommendation = one-sided score test that the true share is at least 50%, on the same readings.
- Its expected gain is 0: a wrong address is not a visibility problem and never moves the index. Priority would then
  always cut it from the capped list, so up to 2 places are held for these fixes.

### 6.2 Rival discovery (`backend/src/app/analysis/rivals.py`)

Names come from the list parser (§3) over the latest run's scored answers. A name is suggested once at
least 3 answers list it as a business, over at least 2 questions. It counts as listed as a business when it carries the
category ("Vijay Vada Pav") or when at least half of that list's items are shops. "14 of 51 answers" counts answers; the interval is Wilson with n = questions, for
the reason above. Near-spellings of a tracked rival are reported separately and not suggested. Tracking a rival changes
which names are counted from then on, and never the brand's own index (§1.3).

---

## 7. Proof of working: the impact ledger (`backend/src/app/analysis/impact.py`, `tracking/impact_ledger.py`)

An entry opens when a recommendation card is moved to **Done**, either by hand or by a Campaign Studio publish. Both go
through `board.save_board`. The prediction is frozen at that moment (expected gain, opportunity, confidence, MDE).
Moving the card out of Done closes the entry. Every new run appends an `evaluation` event, so there is an audit trail
of what the app said when. The ledger is stored at `DATA_DIR/impact/<brand>.jsonl`.

**Evaluation** compares the last admissible run *before* the action with the **first** comparable admissible run
*after* it. That gives the entry's one verdict. Later runs are shown as a reading, without a verdict: judging again after
every run finds a "change" in an unchanged brand about 1 time in 4 over eight runs.

1. **Primary estimate.** The matched change in your VI on the questions the action's gaps target. Some scopes have too
   few questions for a verdict (a question type often has 3). Then the overall index is used, and the card says so
   (`basis: overall`).
2. **Robustness checks**, reported next to the estimate and never folded into it:
   - **untargeted questions**: the same comparison on your other questions, which gives a difference-in-differences
     read, with its own 95% interval;
   - **market drift**: the mean change in competitors' VI on the same answers. A model update that reshuffles everyone
     shows up here;
   - **placebo rate**: how often the same test fired between earlier consecutive runs when nothing was done
     (pairs with a finished action between them are skipped). This is
     the brand's empirical false-alarm rate.
3. **Confounded**: another finished action with an overlapping scope fell inside the same window. Both changes are then
   reported, and neither gets a verdict.
4. **Reused baseline**: the run before the action is the one that first found the gap. Gaps are found when a score is
   low, partly by chance, so the next score tends to rise anyway. A rise is then reported without a verdict. To avoid
   this, run one more check between choosing an action and doing it.
   An entry that is the fix of a planned experiment (§13) shows the experiment's result instead of this verdict.
   The uptake priors learn only from decided experiments on real answers, never from these unplanned entries.
5. **Prediction check**: expected gain against the measured change, converted to overall-index points.

**Why difference-in-differences against competitors is not the primary estimate.** When you move up a list,
competitors move down a slot. A competitor control would therefore exaggerate your gain. It also adds the competitors'
much larger variance: per-question sd for Ashok is 15–18 VI points, against about 5 for Gajanan.

**Wording.**

- Verdicts read "rose after", "no clear change yet", "fell after".
- The card says plainly that a rise after an action is a good sign, not proof.
- This keeps PRD §4 and §11.6 (no causal claims) intact.

---

## 8. Reproducing the results

Every run now stores everything needed to recompute it:

- the raw answers;
- the alias table and its signature;
- the gap `detection_config`;
- the v1 bootstrap seed and iterations;
- `metrics_v2` with its config and config hash;
- the reference MDE and the uptake priors used for its recommendations;
- the code version: the git commit, or `BRANDLENS_CODE_SHA` in images built without `.git`.

**Re-check a run without API keys:**

```bash
cd backend
uv run python scripts/export_bundle.py --brand gajanan_vada_pav --out run.zip   # or GET /brands/{k}/snapshots/{run}/bundle
uv run python scripts/verify_bundle.py run.zip
```

The verifier checks integrity (SHA-256 manifest), then recomputes and diffs:

- detection
- v1 score
- v2 metrics
- gaps
- recommendations

Any check the run predates is shown as SKIP with the reason, never passed silently. Any difference prints the first
differing field. On the live data:

- The latest Gajanan run verifies completely. Detection is skipped because that run predates storing its alias table.
- The two runs from 25–26 Sep differ only in recommendations, because the action matrix changed on 30 Sep (commit
  `511d109`). The verifier warns that those runs did not record their code version.

**Other tools:**

```bash
uv run python scripts/rescore_history.py --brand all --json history.json   # v1 vs v2 for every stored run
uv run python scripts/validate_list_parser.py export --brand gajanan_vada_pav --out slots.csv --n 30 --seed 1
uv run python scripts/validate_list_parser.py score --sheet slots.csv      # after a human fills it in
uv run pytest tests/unit/analysis tests/unit/recommendation tests/unit/tracking
```

- `rescore_history.py` recomputes v2 for older runs from their stored answers with today's competitor list. The result
  is cached under `DATA_DIR/metrics/`, never written into the history, and marked `rescored`.
- The history files' SHA-256 is printed before and after, to show they are untouched.

**New live data.** Re-collecting answers is reproducible statistically, not bit for bit, because the providers sample
at their default temperature. The matched comparison and its MDE are exactly the tools for telling whether a re-run
agrees with an earlier one.

---

## 9. Limitations

- **Training-data answers.** Neither pilot model searches the web. A new listing or article may only reach the answers
  after a model update. A model update changes `model_version`, so matched overlap drops to 0 and the honest verdict
  is "too little to compare". Expect slow, mostly "no clear change" results for small brands.
- **Small scopes.** A question type has about 3 questions, and its MDE is roughly 8–9 VI points. Impact checks then fall
  back to the overall index.
- **Format-dependent parsing.** Placement is reported per provider (parse statistics in the Analytical view). The
  parser has not yet been validated against human labels. `scripts/validate_list_parser.py` sets up that round, like
  `DETECTOR_VALIDATION.md` for the mention detector, and the results are still pending.
- **Detector false positives** remain, e.g. "Shri Gajanan Bhel Puri" matched as Gajanan. v2 inherits the detector.
- **Uptake priors are assumptions** until the ledger has settled outcomes. The calibration data will stay small for
  a long time.
- **Truth Check reads English wording only**, and knows a fixed list of places. Anything else is "unclear", never "wrong".
  Its rules were tuned by reading its verdicts on the stored live runs that asked about Gajanan by name (Sep 2026);
  nobody has measured its error rate against independently labelled answers.
- **Rival discovery prefers missing a shop to suggesting a dish.** A name without the category in it ("Kunj Vihar") is
  only seen in lists where at least half the items are shops. An assistant can also invent a shop, so the owner decides.
- **Rescored history uses today's competitor list**, which is what makes it comparable but may differ from what an old
  run's detector saw.
- **The verdict can come early.** The first comparable run after an action decides, even if it is a day later and the
  AI has not had time to pick up the change. A planned experiment (§13) waits first and pools several checks.
- **An experiment shows an association.** The comparison questions catch changes that hit every question alike, such as a
  model update. They can't catch something else that helped only the target questions.
- **Gap rules are unchanged** (v1 thresholds on detector ranks). Rewriting them on list slots is future work.

---

## 10. Where the code is

| piece | file | tests |
|---|---|---|
| list placement | `analysis/list_parser.py` | `tests/unit/analysis/test_list_parser.py` |
| Visibility Index, cells | `analysis/visibility.py` | `test_visibility.py` |
| statistics | `analysis/stats.py` | `test_stats.py` |
| matched comparison | `analysis/matching.py` | `test_matching.py` (A/A, power) |
| trend v2 | `analysis/trend.py` | `test_trend.py` |
| impact evaluation | `analysis/impact.py` | `test_impact.py` |
| opportunity, priors | `recommendation/opportunity.py` | `tests/unit/recommendation/test_opportunity.py` |
| Truth Check | `analysis/truth_check.py`, `analysis/places.py` | `tests/unit/analysis/test_truth_check.py` |
| rival discovery | `analysis/rivals.py` | `tests/unit/analysis/test_rivals.py` |
| Source Map (§12) | `analysis/source_map.py`, `gap_detector.source_gaps` | `test_source_map.py`, `test_gap_detector.py` |
| rescoring | `tracking/rescore.py` | `tests/unit/tracking/test_rescore.py` |
| impact ledger | `tracking/impact_ledger.py` | `test_impact_ledger.py` |
| experiments (§13) | `analysis/experiment.py`, `tracking/experiments.py` | `test_experiment.py` (false alarms, power), `tests/unit/tracking/test_experiments.py` |
| language gap (§15) | `analysis/language_gap.py`, Devanagari names in `analysis/mention_detector.py` | `test_language_gap.py`, `test_mention_devanagari.py` |
| website check (§16) | `analysis/website.py`, `collection/sources/page_markup.py`, `distribution/site_code.py` | `test_website.py`, `test_page_markup.py`, `test_site_code.py` |
| weekly brief (§14) | `analysis/brief.py`, `tracking/brief.py` | `test_brief.py` |
| bundles | `tracking/bundle.py` | `test_bundle.py` |
| frontend view model | `frontend/src/components/dashboard/visibility.ts` | `visibility.test.ts` |

All `analysis/*` modules are covered by the purity test (no I/O, no LLM; CLAUDE.md).

---

## 11. What changed in v2.1

`MetricConfig.version` is part of the config hash, so v2.0 and v2.1 numbers are never mixed. History is rescored under
v2.1 when it is read; the stored records are not edited, and `verify_bundle.py` recomputes a v2.0 run with the v2.0
formulas (test: `tests/fixtures/run_metrics_v2_0.zip`, made by the earlier code).

Runs drafted before 30 September 2026 used a different action for "how do I" questions (`community_answer`, now
`video`). `verify_bundle.py` recognises them by their missing `reasoning_key` and re-checks them with that table. If a
run stored no alias table and its brand setup is gone, the Visibility Index check is reported as skipped.

| change | why | evidence |
|---|---|---|
| Prose answers weigh 0.5 | "Try A, B, C, D or Gajanan" scored as a first place, because A–D were untracked | one answer: 100 → 50 |
| Wider interval for few questions | the bootstrap was too narrow, most of all for rarely named brands | coverage 86–88% → 91–92% |
| MDE formula | the old figure was detected 43–70% of the time, not 80% | now 77–84% |
| Named in neither run | reported "no change, detectable to 0.0 points" | ±300/Q, no MDE |
| Opportunity target | the median of only the competitors *named* in each cell; equally visible brands showed a 10-point gap | under 1 point |
| Confidence | used another rule than the detector: 100% where the detector's rule held in 39% of resamples | same rule |
| Learned uptake | falls counted as 0 while rises counted in full, so noise raised the priors | falls count |
| One verdict per action | repeated judging | 5% false alarms once, 25% over eight runs |
| Reused baseline | regression to the mean | unchanged brands looked up 38% of the time, 11% with a fresh baseline |
| Placebo rate | included pairs of runs with an action between them | skipped |
| Trend by question | the old bootstrap hid real trends behind differences between questions | a steady rise over 5 runs: 14% → about 50% detected |

**On the pilot data**, no Visibility Index changed: none of the stored answers names a tracked brand in prose. Intervals
became a little wider, MDEs rose by about 30%, and the latest live run's top expected gain fell from +4.6 to +2.2.

---

## 12. Source Map (`backend/src/app/analysis/source_map.py`, `pipeline/source_check.py`)

A **source check** asks the brand's scored questions with web search **on**, reads the pages the answers cite, and ranks
them. Tracking runs keep search off (DESIGN §7, decision 14). The two are different measurements, so a source check is a
record of its own: it never enters the Visibility Index, a run's gaps, the trend or the impact ledger.

**Influence** of a page. Let $Q$ be the questions with at least one answer, and $s_q$ the share of question $q$'s
answers that cite the page. Influence is the mean of $s_q$ over $Q$. A question with more answers does not count more.

**95% range.** The Wilson interval of that mean with $n = |Q|$, the number of *questions*. Answers to one question
resemble each other, so counting answers would claim too much. A share between 0 and 1 varies no more than a yes/no
result with the same mean, so the range errs on the wide side. A bootstrap was rejected because it claims certainty at
the ends: a page cited for 5 of 5 questions would get 100% to 100%, where Wilson gives 57% to 100%.

**Place.** Best place = 1 + the pages whose whole range lies above this one's; worst place = the number of pages − those
whose whole range lies below. The list order alone is not evidence that one page matters more than the next.

**Source gap.** One per page, with evidence = the answers that cite it. All of these must hold:

1. It is cited for at least 2 questions. One question may be chance.
2. The whole page was read. "Not named" is never inferred from a page that was refused, unreadable or cut short.
3. It names a tracked rival and does not name the brand (the same alias matching as for answers).
4. It is not a rival's own page: its site name does not carry a rival's name, nor its path when that is the only rival on it.

The action is always `get_listed_on_page`. Its expected gain is not estimated (uptake prior 0.0), because nothing links a
listing to a later answer yet. A later check can show that a page now names the brand, or that answers name it more
often; neither shows that one caused the other.

**Wrong facts** in the answer replay use Truth Check's rules (§6.1) against today's confirmed facts, and are computed on
read.

**Limits.**

- With the Tavily service, Tavily chooses the pages and the AI writes from them, so influence describes Tavily's search.
- Answers come from developer APIs. The consumer apps may search and cite differently.
- If a service returns a citation mark without an address, that page is missing; the check counts such answers.
- Cited is not the same as decisive: influence says how often a page is used, not that it determined the answer.
- **As of 22 December 2026 no real answer from any of these services has been checked against the parsers.** Checks from
  such a service carry `provider_tested: false` and the UI says so. Service ids move to `web_search.TESTED` once
  `scripts/probe_web_search.py` has been run on them and its output compared by hand.

---

## 13. Experiments (`backend/src/app/analysis/experiment.py`, `tracking/experiments.py`)

An **experiment** is a planned test of one fix. The plan is saved before anything is measured and can't be edited
afterwards, only stopped. That is what the impact ledger (§7) can't offer: there, the questions and the date of the
verdict follow from whatever happens.

**The plan locks** the target questions, the comparison questions, the AIs, the samples per question, the number of checks
before and after the fix, the waiting time and the deadline.

| choice | default | rule |
|---|---|---|
| target questions | the ones the gap is about, topped up by measured opportunity | at least 6 |
| comparison questions | every other scored question | at least 4 |
| checks before / after | 3 / 3 | 1 to 6 each |
| wait after the fix | 14 days (0 on practice data) | 0 to 90 days |
| deadline | fix + wait + (checks after + 1) × days between checks | one spare interval for a missed check |

**Which checks count.** A check must be complete, start after the plan was locked, and ask every locked question on every
locked AI with at least the locked number of samples. So the run that found the gap is never part of the baseline, which
removes the regression to the mean described in §7. The baseline is the last 3 such checks before the fix; the follow-up
is the first 3 that start after the waiting time.

**The change.** The checks on each side are pooled per question × AI, and the two sides are compared as in §5. The same is
done for the comparison questions, and the difference between the two changes gets its own 95% interval. When none of the
comparison questions changed, that interval holds only the target questions' uncertainty, and the UI says that none changed
instead of showing a range of zero width.

**One verdict**, on the day of the last planned check or at the deadline, whichever is first. It is stored and never
recalculated. The verdict words are those of §5, on the target questions. A rise is described without a caveat ("clear")
only when both the change and its difference from the comparison questions exclude 0. When the comparison questions moved
the same way, the text says so.

An AI whose model changed during the test is left out; if that is all of them, there is no verdict. Another finished fix on
the same questions between the first and last counted check makes the result "confounded". Undoing the fix after a check has
seen it stops the experiment. Two running experiments of one kind can't share questions.

**Smallest detectable change.** Shown before the plan is locked. If two single checks differ per question with standard
deviation $s$, then $b$ checks before and $f$ after leave $s\sqrt{(1/b + 1/f)/2}$, which goes into the MDE formula of §5
with the number of target questions. $s$ comes from the brand's own consecutive past checks. With only one past check it
comes from the spread inside that check, which misses day-to-day drift, so the figure is then optimistic and the UI says so.

**Checked by simulation** (1,000 made-up brands per row, 2 AIs, 3 samples, 3 + 3 checks):

| case | questions / targets | planned MDE | "rose after" | "fell after" | clear |
|---|---|---|---|---|---|
| nothing changed | 17 / 8 | | 1.9% | 2.7% | 1.4% |
| nothing changed | 17 / 6 | | 1.5% | 2.7% | 0.7% |
| every question rose alike (naming rate + 0.08) | 17 / 8 | | 30% | 0.1% | 1.3% |
| targets rose by the MDE | 17 / 8 | 8.7 | 83% | 0% | 59% |
| targets rose by the MDE | 17 / 6 | 10.7 | 83% | 0% | 70% |
| targets rose by the MDE | 30 / 14 | 6.1 | 83% | 0% | 62% |

The third row is why the comparison questions matter: a change that hits everything often looks like a rise on the targets,
and is almost never called clear. The price is that "clear" is harder to reach than "rose after". A smaller version of
these checks runs in `test_experiment.py`.

**Two kinds, never mixed.** "answers" experiments use normal runs and the Visibility Index. "web" experiments, for a page in
the Source Map, use source checks (§12) with the same formula on their own answers. Their result is a separate number and is
not drawn on the trend chart.

**On practice data**, the made-up AIs name the brand more often on the target questions once the fix is marked done, so the
demo has something to find. The result teaches the priors nothing.

---

## 14. The weekly brief (`backend/src/app/analysis/brief.py`)

What changed, what is wrong, and one next step. It measures nothing new: it picks and orders figures from the sections
above with fixed rules, and no AI writes any of it.

- **What changed**: the matched comparison (§5) of the newest usable run with the newest one that is about a week older, or
  with the one before if there is none; and experiments decided in the last 7 days.
- **What is wrong**: a failed, skipped or incomplete check; each wrong fact (§6.1); the gap with the largest opportunity, or
  else the most used page that leaves the brand out.
- **Next step**, the first that applies: repair the checks; correct a wrong fact; make the fix an experiment waits for; run
  the check an experiment waits for; wait for a running experiment; the best open suggestion; the most used page that leaves
  the brand out; nothing. No new fix is suggested while an experiment runs, because it would blur the result.

---

## 15. Language gap (`backend/src/app/analysis/language_gap.py`, `pipeline/language_check.py`)

The same unprompted questions are asked in English, Hindi and Marathi, and visibility is compared. A check is its own
record: nothing from it reaches the Visibility Index, the gap rules or a recommendation.

- **Pairing.** Each question has an id that its three versions share. For every question answered in both languages by the
  same AI and model version, take visibility in that language minus visibility in English (§4 formula, in points). The gap is
  the mean of these differences, one per question, so asking a question three times does not count as three questions.
- **Range.** Hindi and Marathi are each compared with English, so each range is **97.5%**; together they hold at least 95% of
  the time (Bonferroni). It is the wider of a t interval and a seeded bootstrap of 4,000 resamples. The smallest detectable
  difference uses the same level and 80% power.
- **No spread.** If every question gives the same difference, including when the brand is never named, the usual range would
  be zero wide. The range is then the mean ± 100·(−ln 0.025)/n points, about ± 369/n (the rule of three at this level).
- **Verdict.** "Less visible" or "more visible" only when the whole range is on one side of zero; otherwise "no clear
  difference". Fewer than 6 matched questions: too little data. Never named in either language: said as such.
- **Real answers get no verdict yet.** A missed name looks exactly like a language gap. Until detection in a language has been
  measured on labelled real answers and added to `VALIDATED_LANGUAGES`, a live check shows its counts and range but says that
  it can't judge. The list is empty today.
- **Shown beside it:** how many translations nobody has approved, how many answers came back in another language, and how
  many were cut short. Qwen isn't offered, because its free tier cuts long answers and Devanagari needs more tokens.

**Finding names in Devanagari.** Names typed for Hindi and Marathi use their own match rule, `devanagari1`: vowel signs count
as part of a word, common Marathi case endings may follow a name (मध्ये, चा, ला and similar), and a space inside a name is
optional. The rule is stored with the alias table only where used, so runs from before it verify unchanged.

**What the arithmetic gives** (simulation, 1,500 trials per case, 300 resamples each, so the last digit is rough):

| Case | Result |
|---|---|
| No real gap | the range holds zero in 97.1 to 99.7% of trials; false "less visible" at most 1.1% |
| 17 questions, each asked once | a drop of about 25 points is found 45% of the time; smallest detectable 37 to 43 points |
| 17 questions, each asked 3 times | the same drop is found 91% of the time; smallest detectable 21 to 26 points |
| 6 questions, each asked 3 times | smallest detectable about 40 points |
| A rarely named brand (10% of answers falling to 1%) | the range is **too narrow**: it holds the true value 90.5% of the time, not 97.5% |

So the default is three times each, and small gaps stay invisible. A smaller version of these checks runs in
`test_language_gap.py`.

**Limits.** A gap can come from how a question was translated as well as from its language. The Hindi and Marathi questions of
the pilot brands were drafted by an AI, and no native speaker has approved them. The practice AI is told to name the brand
less often in Hindi and Marathi, so its result only shows how the page works.

---

## 16. Website check (`backend/src/app/analysis/website.py`, `pipeline/website_check.py`)

Opens the shop's own page and up to 3 contact or about pages through the guarded page reader (§12). It asks no AI and gives no
score: a list of findings, each a fact about one reading. It never says that a fix makes an AI recommend the shop.

- **May AI read it?** Whether the page opens, uses https, asks search engines to leave it out (`noindex`, `nosnippet`), and what
  robots.txt says to each crawler for that page. Keeping out a crawler that collects pages for answers is a problem. Keeping
  out a training crawler is the owner's choice and is only "good to know".
- **Can a machine find the details?** Whether the page as sent has text (fewer than 40 words probably means scripts fill it in), and
  whether the name, the confirmed place and the confirmed hours are on it. Only facts the owner confirmed are compared.
- **Markup.** Missing business markup is worth adding, not a problem: Google says its AI features need no special
  schema.org markup. Markup that contradicts a confirmed fact is a problem.
- **"Not checked" is an answer.** If robots.txt keeps BrandLens out, or the page could only be read in part, the check says so
  and does not report something as missing.

The code to paste (`distribution/site_code.py`) has business details, visible questions and answers in three languages, and the same
as FAQ markup. It is filled only from confirmed facts, by fixed rules. Google stopped showing FAQ rich results in May 2026, and the
page says so.

Crawler roles come from the companies' own pages, read on 2026-12-22:
[OpenAI](https://developers.openai.com/api/docs/bots.md),
[Anthropic](https://support.claude.com/en/articles/8896518),
[Perplexity](https://docs.perplexity.ai/docs/resources/perplexity-crawlers),
[Google-Extended](https://developers.google.com/crawling/docs/google-extended),
[Google's AI features](https://developers.google.com/search/docs/appearance/ai-features) and
[controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls).
Bingbot is listed as feeding Copilot's answers, which we have **not** confirmed on an official Microsoft page.

**Limits.** One reading, from our server. It can't see firewall blocks aimed at other crawlers, or settings kept in Google Search
Console or Bing Webmaster Tools. OpenAI and Perplexity say that a page opened because a user asked may ignore robots.txt.
