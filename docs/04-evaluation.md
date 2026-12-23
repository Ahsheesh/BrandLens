# Evaluation

How well BrandLens measures what it claims to measure, as of December 2026. The method itself is in
[METRICS_v2.md](METRICS_v2.md).

## Summary

| Question | Answer | Status |
|---|---|---|
| Does the software do what the code intends? | 759 automated backend tests pass | Measured |
| Can a run's numbers be reproduced? | Yes, all six checks pass on a fresh run | Measured |
| How often does it report a change that did not happen? | 3.5% to 5.1% of the time, against a 5% target | Measured on simulated runs |
| Does it detect real changes as small as it says? | **No.** It detects about 66% of them, not the stated 80% | Measured on simulated runs |
| Does the headline 95% interval hold? | Yes for the questions asked (97%); 88% to 92% for all similar questions | Measured on simulated runs |
| **How accurate is brand-name detection?** | **Not measured** | **Pending human labels** |
| How accurate is list-position reading? | Not measured | Pending human labels |
| Does following the advice raise visibility? | Not known | Needs completed actions and later runs |

Simulated runs test the statistics. They say nothing about whether brand names are detected correctly in real answers.

## Detector accuracy: pending

Every score depends on finding brand names in AI answers. The detector is deterministic, so it always gives the same
result for the same text, but that does not make it correct. **No accuracy figure should be quoted until two people have
labelled a sample.**

| Scope | Rows | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| Overall | pending | pending | pending | pending |
| The brand itself | pending | pending | pending | pending |
| Competitors | pending | pending | pending | pending |

Agreement between the two people (Cohen's kappa): pending.

One error is already known: "Shri Gajanan Bhel Puri", a different shop, is counted as Gajanan Vada Pav.

To fill the table:

1. Export a sheet from a **live** run. The tool samples each brand's latest run by default, which may be synthetic, so
   pass the run you want:
   `uv run python scripts/validate_detector.py export --brand gajanan_vada_pav --run <run_id> --out sheet.csv --n 200 --seed 1`
2. Two people label every row without seeing each other's answers or the detector's.
3. A third person settles the disagreements.
4. Run `uv run python scripts/validate_detector.py score --sheet sheet.csv` and copy the table here and into
   [DETECTOR_VALIDATION.md](DETECTOR_VALIDATION.md), which has the labelling rules.

Two cautions when reading the result:

- **Sample size.** The default of 30 rows is too few. If 90% of 100 detected rows are right, the 95% range for precision
  is still about 83% to 94%.
- **Recall will look better than it is.** The sheet deliberately holds about half detected and half undetected rows,
  while most real rows are undetected. Precision is unaffected, but recall and F1 must be reweighted to the real mix
  before they are quoted as overall accuracy.

List positions need the same exercise, using `scripts/validate_list_parser.py`.

## Statistical checks

`scripts/simulate_error_rates.py` invents brands whose true visibility is known, runs them through the real analysis
code, and counts how often the answer is right. It uses the pilot setup of 17 questions, 2 AIs and 3 answers each, with
3,000 trials per figure. A "mixed" brand is named in 0% to 50% of answers depending on the question; a "rarely named"
one is named mostly in 4 of the 17 questions.

```bash
cd backend && uv run python scripts/simulate_error_rates.py
```

### False alarms

Two runs of a brand that did not change:

| Verdict shown | Mixed brand | Rarely named brand | Expected |
|---|---:|---:|---:|
| "Rose after" or "fell after" | 5.1% | 3.5% | 5% |
| "Probably rose" or "dipped a little" | 14.8% | 14.8% | 15% |

This works as intended. The softer verdicts are wrong about one time in seven when nothing changed, so they should not
be reported as results.

### Detecting real changes

The app shows a "smallest detectable change" with each comparison, defined as the change it would detect 80% of the
time. The simulation shows that figure is too optimistic:

| True rise, relative to the figure shown | Detected as "rose after" |
|---|---:|
| 1 × | 65.6% |
| 1.25 × | 82.3% |
| 1.5 × | 92.2% |

The cause is a mismatch in `analysis/stats.py`. The figure is calculated as 2.80 × spread ÷ √questions, which suits
large samples, while the verdict uses a stricter small-sample test. The fewer the questions, the wider the mismatch,
even with ideal data:

| Matched questions | Rises of 1 × detected |
|---:|---:|
| 4 | 48.6% |
| 8 | 67.8% |
| 17 | 74.6% |

Until this is corrected, treat the real threshold as about 1.25 times the figure shown for 17 questions, and more for
fewer. The error does not create false claims of success, but it makes "no clear change" sound more certain than it is.

[METRICS_v2.md](METRICS_v2.md) §5 quotes 7% false alarms and 81% detection at 1.5 ×. Those came from smaller tests (300
and 150 trials) on one fixed brand for detection, and rerunning them gives the same numbers. The tables here use more
trials and many simulated brands, so prefer these.

### Headline interval

| The 95% interval contains the true index for | Mixed brand | Rarely named brand |
|---|---:|---:|
| exactly the questions asked | 97.6% | 96.6% |
| all similar questions a customer might ask | 92.1% | 88.0% |

The interval is reliable for the questions asked. It is slightly too narrow as a statement about every question
customers might ask, mostly because 17 questions is a small sample.

## Reproducibility

Each run stores its answers and every setting used. An exported run can be recalculated with no API keys:

```bash
cd backend
uv run python scripts/export_bundle.py --brand gajanan_vada_pav --out run.zip
uv run python scripts/verify_bundle.py run.zip
```

On a new synthetic run of 51 answers, all six checks passed: file integrity, detection, the old score, the Visibility
Index, gaps and recommendations. This proves the arithmetic is repeatable, not that detection is accurate.

## Results on live data

These figures come from [METRICS_v2.md](METRICS_v2.md) §4.1 and were not recalculated for this document, because the
live answers are not in the repository. In the latest recorded run for Gajanan Vada Pav (September 2026, two AIs, 17
questions):

- The brand was named in 4 of 102 answers.
- Its Visibility Index was 2.1 out of 100, with a 95% interval of 0.0 to 4.9.
- It ranked last of the six tracked businesses. The leader, Ashok Vada Pav, scored 26.5.

This is one brand on two AI models over about a week. It does not support general claims about AI visibility.

## Limitations

- Detection and list reading have not been checked against human judgement.
- The simulations assume each answer is independent and every mention has the same position. Real answers vary more.
- The AIs answered without web search, so a fix may take months to show, if it ever does.
- Expected gains rest on assumed percentages for each kind of action, not on measured results.
- A rise after an action is not proof that the action caused it.

## Next steps

1. Label a sample and fill in the detector table.
2. Correct the smallest detectable change, then rerun the simulation.
3. Label list positions.
4. Collect repeat runs on the pilot brands before drawing conclusions about any action.
