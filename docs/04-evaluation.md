# Evaluation

How well BrandLens measures what it claims to measure, as of December 2026. The method itself is in
[METRICS_v2.md](METRICS_v2.md).

## Summary

| Question | Answer | Status |
|---|---|---|
| Does the software do what the code intends? | 1,198 automated backend tests pass | Measured |
| Can a run's numbers be reproduced? | Yes. No check failed on 14 stored runs and a new one | Measured |
| How often does it report a change that did not happen? | 3.5% to 5.1% of the time, against a 5% target | Measured on simulated runs |
| Does it detect real changes as small as it says? | Yes. It detects 83% to 85% of them, against a stated 80% | Measured on simulated runs |
| Does the headline 95% interval hold? | Yes for the questions asked (98%); 93% to 95% for all similar questions | Measured on simulated runs |
| How accurate is brand-name detection? | Almost no false names. It missed 17% of real ones; a fix cuts that to about 2% on the same answers | **Labelled by AI, not by people**; one brand |
| How accurate is list-position reading? | Not measured | Pending human labels |
| Does following the advice raise visibility? | Not known | Needs completed actions and later runs |

Simulated runs test the statistics. They say nothing about whether brand names are detected correctly in real answers.

## Detector accuracy: AI-labelled

Every score depends on finding brand names in AI answers. The detector is deterministic, so it always gives the same
result for the same text, but that does not make it correct.

On 22 December 2026 Claude, an AI, labelled all 788 distinct real answers stored for Gajanan Vada Pav, checking each for
the 6 tracked businesses (4,728 checks). **These are not human labels.** There was one labeller, so there is no agreement
score (Cohen's kappa), and the human part of AC-12 is still open. Always quote these figures as AI-labelled.

| Scope | Correct | False alarms | Missed | Precision | Recall (95% range) |
|---|---:|---:|---:|---:|---:|
| All questions | 1,015 | 1 | 207 | 1.00 | 0.83 (0.79 to 0.88) |
| Scored questions only | 774 | 1 | 195 | 1.00 | 0.80 (0.75 to 0.85) |
| The brand itself, scored questions | 34 | 1 | 0 | 0.97 | 1.00 |

Precision is the share of detected names that were right. Recall is the share of real names that were found.

- **The brand itself was never missed**, but 34 mentions is a small sample.
- **All the misses were competitors.** Aaram Vada Pav was the worst, found in only 35% of the scored answers that named it,
  because the AIs often write "Aram". Other names were missed because Groq puts an unusual space character inside them.
- **The one false alarm** was "Shri Gajanan Bhel Puri", a different shop.

The missing spellings and spaces have since been added:

| Scope, after the fix | Correct | False alarms | Missed | Precision | Recall |
|---|---:|---:|---:|---:|---:|
| All questions | 1,198 | 1 | 24 | 1.00 | 0.98 |
| Scored questions only | 945 | 1 | 24 | 1.00 | 0.98 |

**The second table is optimistic**, because the fix was chosen from the same answers it is tested on. It needs checking on
new runs. No real answers exist yet for the optician or perfume pilots, and none of the stored answers are mainly in Hindi
or Marathi, so accuracy there is unknown.

The labelling method, results for each competitor and steps for a human round are in
[DETECTOR_VALIDATION.md](DETECTOR_VALIDATION.md). List positions still need the same exercise, using
`scripts/validate_list_parser.py`.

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
| "Leaning up" or "leaning down", could be chance | 14.8% | 14.8% | 15% |

This works as intended. The softer verdicts are wrong about one time in seven when nothing changed, so they should not
be reported as results.

### Detecting real changes

The app shows a "smallest detectable change" with each comparison, defined as the change it would detect about 80% of the
time. This is how often a real rise of exactly that size was reported as "rose after":

| Matched questions | Detected |
|---:|---:|
| 4 | 84.3% |
| 6 | 82.6% |
| 8 | 83.3% |
| 17 | 83.3% |
| 33 | 85.4% |

The figure holds and is slightly cautious. Before metrics v2.1 it was too small: only 66% of such rises were detected with
17 questions. [METRICS_v2.md](METRICS_v2.md) §11 describes the correction.

These rises are set from each simulated brand's true noise. In real use the noise is estimated from the two runs being
compared, so the figure shown varies around the right value.

[METRICS_v2.md](METRICS_v2.md) §5 quotes 7% false alarms and 77% to 84% detection. Those come from smaller tests, and the
detection test sets the size of the rise differently, so small differences are expected.

### Headline interval

| The 95% interval contains the true index for | Mixed brand | Rarely named brand |
|---|---:|---:|
| exactly the questions asked | 98.4% | 98.3% |
| all similar questions a customer might ask | 94.8% | 92.6% |

The interval is reliable, and a little cautious, for the questions asked. As a statement about every question customers
might ask, it is close to 95% but still slightly too narrow for a rarely named brand.

## Reproducibility

Each run stores its answers and every setting used. An exported run can be recalculated with no API keys:

```bash
cd backend
uv run python scripts/export_bundle.py --brand gajanan_vada_pav --out run.zip
uv run python scripts/verify_bundle.py run.zip
```

There are six checks: file integrity, detection, the old score, the Visibility Index, gaps and recommendations.

- On a new synthetic run of 51 answers, all six passed.
- On all 14 stored runs for Gajanan Vada Pav (7 live, 7 synthetic), nothing failed. The two newest passed all six. The other
  12 passed five, and detection was skipped because they were recorded before the list of names was saved with each run.

This proves the arithmetic is repeatable, not that detection is accurate.

## Results on live data

These figures were recalculated from the stored answers with metrics v2.1 and today's list of names. In the latest live run
for Gajanan Vada Pav (26 October 2026, two AIs, 17 questions):

- The brand was named in 8 of 102 answers.
- Its Visibility Index was 3.6 out of 100, with a 95% interval of 0.7 to 6.6.
- It ranked last of the six tracked businesses. The leader, Ashok Vada Pav, scored 32.8 (16.7 to 48.9).
- Compared with the run on 13 October, it was up 1.3 points. The smallest detectable change was 3.4, and the
  verdict was "leaning up, could be chance", so this is not evidence of a real rise.

This is one brand on two AI models over about a month. It does not support general claims about AI visibility.

## Limitations

- No person has checked detection or list reading. Detection has only been checked by an AI, on one brand.
- The simulations assume each answer is independent and every mention has the same position. Real answers vary more.
- The AIs answered without web search, so a fix may take months to show, if it ever does.
- Expected gains rest on assumed percentages for each kind of action, not on measured results.
- A rise after an action is not proof that the action caused it.

## Next steps

1. Check the detector fix on new runs, and on the other pilot brands.
2. Have two people label a sample, to settle AC-12.
3. Label list positions.
4. Collect repeat runs on the pilot brands before drawing conclusions about any action.
