# Detector validation (AC-12)

## Purpose

`MentionDetector` (`backend/src/app/analysis/mention_detector.py`) is a **deterministic**
alias-table matcher: the same response text and alias table always produce the same mentions,
which is what makes it testable, auditable and cheap (DESIGN_v1 §1.6, §4 — no I/O, no LLM calls).

**Determinism is not the same thing as accuracy.** A deterministic detector can still be
systematically wrong — missing paraphrased mentions, or over-matching a common word that happens
to equal a brand name. AC-12 exists to measure that gap directly: compare the detector's verdicts
against independent human judgment on a sampled subset, and report

- **precision / recall / F1** of the detector against human-labelled ground truth, and
- **Cohen's kappa** between the two human annotators (so a low precision/recall number can be told
  apart from "the humans themselves couldn't agree on this either").

This is a once-in-a-while calibration exercise, run by the team, not part of the live pipeline.

## Procedure

Two people label, and a third settles disagreements. Allow the two labellers one sitting each.

1. **Export** (one person, below). This samples 50 real answers and writes `sheet.label.html`.
2. **Send that page to both labellers.** They open it in a browser, pick A or B, and answer Yes or No for
   each business. It works offline, saves progress, and never contains the detector's verdicts.
3. **They work alone** and each send back the file it downloads (`labels_A.csv`, `labels_B.csv`). Nobody
   opens `sheet.verdicts.json`, and nobody uses an AI to label.
4. **Merge** the two files. If they disagreed anywhere, this writes `sheet.disagreements.html` for the third
   person, whose file is merged the same way. Unsettled rows are left out of precision and recall but still
   count towards kappa.
5. **Score**, and paste the table into *Results* below.

### What counts as a "mention" (blind labelling guidelines)

Label a row `yes` if the response text names that specific tracked entity (the brand itself, or
one specific competitor) — read the excerpt in `response_text` for the row's `entity_label` and
judge it the way a customer reading the answer would. In particular:

- **Possessives and plurals count.** "Gajanan's vada pav is great" or "several Aarams have opened
  nearby" both name the brand/competitor — mark `yes`.
- **Misspellings/near-misses that a reader would still recognize count** ("Jumboking" for "Jumbo
  King"), but a name that is merely *similar* to a different, unrelated business does not.
- **A generic word that happens to equal a brand name does *not* count** unless it's clearly being
  used as the brand name in context. E.g. "Goli" the competitor vs. an unrelated use of the word
  "goli"; "Fogg" the perfume competitor vs. weather fog. When in doubt, read the surrounding
  sentence, not just the matched word.
- **Parenthetical / incidental mentions still count as mentions** for this exercise (the detector
  flags them separately as `is_passing_mention` for scoring purposes, but a mention is a mention
  for AC-12 labelling — we're validating "did the detector see the name", not the passing-mention
  heuristic).
- **Known detector risk to watch for:** `mention_detector.py`'s alias pattern appends an optional
  `(?:'s|s)?` suffix to every alias to catch possessives and plurals — e.g. "Fogg" also matches
  "Foggs" or "Fogg's". This can over-match a word that merely *starts with* the alias followed by
  an `s`/`'s` and is otherwise unrelated. If a `yes` verdict looks like it hinges on that trailing
  `s`, look closely at whether the base word before the suffix is actually being used as the brand
  name — this is the detector's most likely source of false positives.

- **Any script counts.** A name written in Hindi or Marathi (Devanagari) is a mention of that business.

Do not use `detected_alias` or any other detector-provided column while labelling if present —
the default `export` mode (`--blind`) doesn't put it in the sheet at all, precisely so you aren't
biased by it.

## Commands

```bash
cd backend

# 1. Export: 50 answers sampled across every brand's stored real runs. --seed makes it repeatable.
uv run python scripts/validate_detector.py export --out labelling/sheet.csv --seed 1
#    Narrower: --brand gajanan_vada_pav, --run <run id>, --answers 60

# 2. Merge the labellers' files, then (only if needed) the third person's.
uv run python scripts/validate_detector.py merge --sheet labelling/sheet.csv --a labels_A.csv --b labels_B.csv
uv run python scripts/validate_detector.py merge --sheet labelling/sheet.csv --adjudicated labels_adjudicator.csv

# 3. Score.
uv run python scripts/validate_detector.py score --sheet labelling/sheet.csv
```

`export` writes three files: `sheet.csv` (one row per answer and tracked business), `sheet.label.html` (the
page for labellers) and `sheet.verdicts.json` (the detector's verdicts, hidden from labellers and read by
`score`). `--no-blind` puts the verdicts in the sheet for a quick look; never use it for a real round.

### How the sample is drawn, and why

- **Whole answers, drawn at random, with every tracked business asked about in each.** An earlier version drew
  half its rows from "detected" and half from "not detected". Most businesses are absent from most answers, so
  that under-represented the rows where misses hide and made recall look better than it is.
- **Real answers only.** Synthetic demo answers are built from the same names the detector looks for, so it would
  score near-perfectly on them and prove nothing.
- **All stored runs**, not only the latest, with identical answers counted once.
- 50 answers sits inside the planned 45–65 (DESIGN_v1 §3.4).

## The check in CI

Every pull request runs `scripts/detector_gate.py`: the detector and the alias table in that change, against a
labelled set of real answers. It fails when precision or recall falls below `backend/eval/detector_baseline.json`.

- **The dataset is private.** This repository is public, so the answers are never committed, and the job prints only
  counts and rates. It comes with a card (`DATASET_CARD.md`) saying who labelled it and that it covers one brand.
- **Pinned.** The baseline holds the dataset's SHA-256; another version of the file is refused.
- **Floors only go up.** CI compares the baseline with the one on the base branch and fails if any floor or the row
  count went down. Lowering one is a decision for the owner, made in the open.
- **First floors.** They are copied from the AI-labelled figures below (after the fix) and have not been re-measured,
  because no packed dataset exists yet. `pin` refuses a dataset that measures below them.
- **What it does not show.** Accuracy for other brands, for Hindi or Marathi, or against a human reader. The alias
  fix was chosen from the same answers, so these figures are optimistic; the check guards against getting worse.

**Setting it up** (until then the job skips with a notice):

1. Make the dataset from a filled-in sheet, outside the repository:
   `uv run python scripts/detector_gate.py pack --sheet labelling/sheet.csv --out ~/brandlens-dataset --labelled-by ai`
2. Pin it and commit the baseline:
   `uv run python scripts/detector_gate.py pin --dataset ~/brandlens-dataset/detector_dataset.csv`
3. Put `detector_dataset.csv` and its card somewhere private, such as a private GitHub repository.
4. Add the Actions secrets `DETECTOR_DATASET_URL` and `DETECTOR_DATASET_TOKEN` (a read-only token for that place
   only). For GitHub the address is
   `https://api.github.com/repos/<owner>/<repo>/contents/detector_dataset.csv?ref=<commit>`.

A pull request from a fork gets no secrets, so it skips. Anyone who can push a branch here can change the script that
reads the dataset, so give that access only to people who may read it.

## Interpreting the results

### Precision / recall / F1

Computed per PRD §10.1 conventions, over the sampled subset, for the detector treated as a binary
classifier ("does entity X get mentioned in this response?") against the annotators'
adjudicated/consensus labels:

- **Precision** — of the rows the detector called `yes`, what fraction were actually mentions?
  Low precision means the detector over-matches (false positives) — the `(?:'s|s)?` suffix risk
  above is the leading suspect.
- **Recall** — of the rows that actually are mentions, what fraction did the detector catch? Low
  recall means the detector under-matches (missed paraphrases, unlisted aliases, etc).
- **F1** — harmonic mean of the two, reported alongside them rather than instead of them, since a
  single number can hide which failure mode dominates.

Each rate has a 95% Wilson interval. Quote the interval, not just the rate: a small brand is named in few
answers, so the *Self* row can rest on a handful of cases. A dash means nothing was counted (0 out of 0), which
is "unknown", not zero. Rows from one answer are related, so the true intervals are slightly wider.

Reported **overall**, for **scored questions only** (the ones behind the Visibility Index), by script when the
sample has both Latin and Devanagari answers, and split by **entity kind** (self vs. competitor) — a detector that's
accurate on the brand's own name but weak on competitor aliases (or vice versa) is a different
problem to fix than one that's uniformly weak.

### Cohen's kappa (inter-annotator agreement)

Measures whether the two *human* annotators agree with each other, correcting for the agreement
expected by chance alone. Interpreted using the Landis & Koch (1977) bands:

| kappa       | agreement       |
|-------------|-----------------|
| < 0.00      | poor            |
| 0.00 – 0.20 | slight          |
| 0.21 – 0.40 | fair            |
| 0.41 – 0.60 | moderate        |
| 0.61 – 0.80 | substantial     |
| 0.81 – 1.00 | almost perfect  |

A **low kappa is a warning sign about the labelling task itself**, not (necessarily) about the
detector: if the humans can't agree on what counts as a mention, a low detector precision/recall
number is less meaningful, because "ground truth" itself is shaky. In that case, refine the
labelling guidelines above (with concrete disputed examples) and re-label before trusting the
precision/recall numbers.

## Results

### AI-labelled check, 2026-12-22 (not a human round)

Labelled by Claude at the project owner's request. **These are not human labels**, there was one labeller, and
so there is no Cohen's kappa. The human part of AC-12 is still open; a human round can be added below.

- **Answers:** all 788 distinct stored real answers for Gajanan Vada Pav (Gemini and Groq, September–October 2026),
  times 6 tracked businesses = 4,728 checks. The other pilots have only synthetic data.
- **Detector:** as of commit `8880e5a`, with the brand's alias table at that commit.
- **Method:** every word in the answers resembling a tracked name (including misspellings and Devanagari) was
  searched for. Full names were counted as mentions by rule, and the 193 cases without a full name were judged
  from their surrounding text. The answers were not each read start to finish, so an unrecognisable spelling could
  have been missed, which would make true recall slightly lower.

| Scope | N | Correct / false alarm / missed | Precision (95% range) | Recall (95% range) |
|---|---:|---:|---:|---:|
| Overall | 4728 | 1015 / 1 / 207 | 1.00 (1.00–1.00) | 0.83 (0.79–0.88) |
| Scored questions only | 3474 | 774 / 1 / 195 | 1.00 (0.99–1.00) | 0.80 (0.75–0.85) |
| Self, scored questions | 579 | 34 / 1 / 0 | 0.97 | 1.00 |
| Aaram Vada Pav, scored | 579 | 70 / 0 / 132 | 1.00 | 0.35 |
| Ashok Vada Pav, scored | 579 | 243 / 0 / 27 | 1.00 | 0.90 |
| Graduate Vada Pav, scored | 579 | 133 / 0 / 15 | 1.00 | 0.90 |
| Jumbo King, scored | 579 | 158 / 0 / 16 | 1.00 | 0.91 |
| Goli Vada Pav, scored | 579 | 136 / 0 / 5 | 1.00 | 0.96 |

Ranges come from resampling whole questions, because answers to one question are related.

**Why names are missed**

- **Spelling:** answers often write "Aram Vada Pav", which is not an alias of Aaram Vada Pav.
- **Special spaces:** Groq often puts a narrow no-break space (U+202F) inside names such as "Ashok Vada Pav". The
  alias match expects an ordinary space.
- **Short or loose names:** "Goli" alone, and "Jumbo Vada Pav" used for the Jumbo King chain.

**Doubtful cases:** 55 of the 207 misses are judgement calls, such as "Aram Vada Pav" given a location other than
CST/Fort. Leaving them out, recall is 0.87 overall and 0.85 on scored questions.

The one false alarm is "Shri Gajanan Bhel Puri", a different business.

**After the fix.** `BrandConfig.alias_table()` now adds each name with no-break spaces, and the pilot adds "Aram
Vada Pav", "Aram" and "Goli". On the same answers and AI labels:

| Scope | Correct / false alarm / missed | Precision | Recall |
|---|---:|---:|---:|
| Overall | 1198 / 1 / 24 | 1.00 | 0.98 |
| Scored questions only | 945 / 1 / 24 | 1.00 | 0.98 |

**This is optimistic**, because the fix was chosen from these same answers. The only check on other answers is small:
in 113 Prashant Corner answers, the rival "Tip Top" is now found in 14 of 15 instead of 10 of 15, from the spaces
alone. New runs are needed to test the added spellings. "Jumbo Vada Pav" was left out on purpose, because it is often
the name of a dish.

### Hindi and Marathi answers: not measured

Names in Devanagari use a separate rule (METRICS_v2 §15) that has only been tested on made-up sentences. The figures above are for
English questions and say nothing about it. The labelling sheet splits by script, not by the language asked, so a round needs the
answers of one language check at a time. When a language has been measured and is good enough, add it to
`VALIDATED_LANGUAGES` in `analysis/language_gap.py`; until then real checks give no verdict.

### Human-labelled round

*(Do not fabricate values here — fill this in only after a real labelling round with
`scripts/validate_detector.py score`.)*

- **Date:** _TBD_
- **Sample:** _TBD (brand(s), n rows, seed if any)_
- **Annotators:** _TBD_

| Scope | N | Correct / false alarm / missed | Precision (95% CI) | Recall (95% CI) | F1 |
|---|---:|---:|---:|---:|---:|
| Overall | — | — | — | — | — |
| Self | — | — | — | — | — |
| Competitor | — | — | — | — | — |
| Scored questions only | — | — | — | — | — |

Cohen's kappa: **—** (—) — n=—, po=—, pe=—

Disagreements: — of — rows (— unresolved / not yet adjudicated).

_Notes on any patterns in disagreements or detector errors (e.g. confirmed instances of the
`(?:'s|s)?` suffix over-matching):_ _TBD_
