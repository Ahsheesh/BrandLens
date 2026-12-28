"""The substring shortcut in MentionDetector is for speed only: results must not change."""

from __future__ import annotations

from app.analysis import mention_detector, rivals
from app.analysis.types import DEVANAGARI_RULE, EntityAlias

TABLE = (
    EntityAlias("self", "self", ("Chai Adda", "Chai\u00a0Adda", "चाय अड्डा")),
    EntityAlias("tea_post", "competitor", ("Tea Post", "Café Tapri", "Kettle-House", "Sip & Co.")),
    EntityAlias("irani", "competitor", ("Irani", "इराणी"), DEVANAGARI_RULE),
)
TEXTS = [
    "Try **Chai\u00a0Adda** or CHAI ADDA, then Tea\u202fPost's counter (Sip & Co. is near).",
    "1. **CAFÉ TAPRI** – busy\n2. **Kettle-House**\n3. **IRANİ**\n4. **Iranı cafe**",
    "चाय अड्डा चांगला आहे, इराणीचा चहा पण. Iraniचा चहा.",
    "Nothing to see here. Chai and tea everywhere, but no Adda by that name.",
    "1. **Banyan Brew**\n2. **Tea Post**\n3. **Kettle-House**",
    "1. **Banyan Brew**\n2. **Chai Adda**",
    "Go to **Banyan\u00a0Brew**.\n\n- **Banyan Brew**\n- **Tea Post**",
    "1. **BANYAN BREW**\n2. **Chai Adda**\n3. **Tea Post**",
]


def _results():
    observations = [
        {"observation_id": str(i), "query_text": f"question {i % 3}", "provider_id": "p", "response_text": t}
        for i, t in enumerate(TEXTS)
    ]
    return (
        [mention_detector.find_spans(t, TABLE) for t in TEXTS],
        [mention_detector.detect_mentions(t, TABLE) for t in TEXTS],
        rivals.discover_rivals(observations, TABLE, "tea stall"),
    )


def test_shortcut_changes_nothing(monkeypatch):
    fast = _results()
    monkeypatch.setattr(mention_detector, "_needle", lambda alias: "")
    monkeypatch.setattr(rivals, "may_name", lambda text, names: True)
    assert _results() == fast
    assert [r["name"] for r in fast[2]["rivals"]] == ["Banyan Brew"]
