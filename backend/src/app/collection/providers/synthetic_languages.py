"""Practice answers in English, Hindi and Marathi for the offline language check. NOT a real AI, no
network. English answers come from `SyntheticProvider`; the other two are built from short templates.

The brand is made up to be named less often in Hindi and least often in Marathi, so the page has
something to show. That says nothing about real AI. Everything built from it is labelled synthetic.
"""

from __future__ import annotations

import random
from collections import defaultdict
from collections.abc import Mapping, Sequence

from app.analysis.mention_detector import find_spans
from app.analysis.types import EntityAlias
from app.brands.registry import SELF_ENTITY_ID, BrandConfig
from app.collection.providers.synthetic import _DEFAULT_PROFILE, _PROFILES, SyntheticProvider, _seed
from app.collection.types import CollectionResult, QuotaState, SamplingParams

MODEL_VERSION = "synthetic-languages-v1"
_PRESENCE_FACTOR = {"hi": 0.75, "mr": 0.4}
_ANSWERS_IN_ENGLISH = 0.06  # real AIs sometimes ignore the language asked in

_WORDS = {
    "hi": {
        "intro": ("यहां कुछ अच्छे विकल्प हैं:", "लोग अक्सर इन जगहों के नाम लेते हैं:", "आप इन विकल्पों को देख सकते हैं:"),
        "about": ("स्वाद और गुणवत्ता के लिए जाना जाता है।", "दाम ठीक हैं और सेवा अच्छी है।", "स्थानीय लोगों में लोकप्रिय है।",
                  "कई जगहों पर इसकी शाखाएं हैं।"),
        "fillers": ("रॉयल", "श्री साई", "न्यू क्लासिक", "सनराइज"),
        "close": "जाने से पहले समय और दाम एक बार जांच लें, क्योंकि ये बदल सकते हैं।",
    },
    "mr": {
        "intro": ("येथे काही चांगले पर्याय आहेत:", "लोक बहुतेक वेळा ही नावे सुचवतात आणि ती लोकप्रिय आहेत:", "तुम्ही हे पर्याय पाहू शकता:"),
        "about": ("चव आणि गुणवत्तेसाठी प्रसिद्ध आहे.", "किंमत योग्य आहे आणि सेवा चांगली आहे.", "स्थानिक लोकांमध्ये लोकप्रिय आहे.",
                  "अनेक ठिकाणी शाखा आहेत."),
        "fillers": ("रॉयल", "श्री साई", "न्यू क्लासिक", "सनराइज"),
        "close": "जाण्यापूर्वी वेळ आणि किंमत तपासा, कारण त्या बदललेल्या असू शकतात आणि माहिती जुनी असेल.",
    },
}


class SyntheticLanguageProvider:
    """`language_of` maps each question text to the language it is written in."""

    model = MODEL_VERSION

    def __init__(self, brand: BrandConfig, names: Mapping[str, Sequence[str]], language_of: Mapping[str, str],
                 alias_table: tuple[EntityAlias, ...]):
        self._brand, self._language_of, self._table = brand, language_of, alias_table
        labels = brand.entity_names()
        self._names = {eid: (tuple(names.get(eid) or ()) or (label,))[0] for eid, label in labels.items()}
        self._english = SyntheticProvider(brand)
        self._calls: dict[str, int] = defaultdict(int)

    def query(self, prompt: str, params: SamplingParams) -> CollectionResult:
        lang = self._language_of[prompt]
        rng = random.Random(_seed(self._brand.brand_key, "languages", prompt, self._calls[prompt]))
        self._calls[prompt] += 1
        if lang == "en" or rng.random() < _ANSWERS_IN_ENGLISH:
            text = self._english.query(prompt, params).payload
        else:
            text = self._answer(prompt, lang, rng)
        return CollectionResult("synthetic", "llm", MODEL_VERSION, text, 0, None, {"synthetic": True})

    def quota_state(self) -> QuotaState:
        return QuotaState(remaining_today=None, daily_limit=None)

    def _answer(self, prompt: str, lang: str, rng: random.Random) -> str:
        words = _WORDS[lang]
        asked_about = find_spans(prompt, self._table)
        rivals = [n for eid, n in self._names.items() if eid != SELF_ENTITY_ID and eid not in asked_about]
        entries = rng.sample(rivals, min(len(rivals), rng.randint(1, 3)))
        entries += rng.sample(words["fillers"], 2)
        rng.shuffle(entries)
        profile = _PROFILES.get(self._brand.brand_key, _DEFAULT_PROFILE)
        if rng.random() < profile.presence * _PRESENCE_FACTOR[lang]:
            entries.insert(min(len(entries), rng.randint(*profile.rank_range) - 1), self._names[SELF_ENTITY_ID])
        lines = [f"{i}. **{name}** – {rng.choice(words['about'])}" for i, name in enumerate(entries, 1)]
        return "\n".join([rng.choice(words["intro"]), "", *lines, "", words["close"]])
