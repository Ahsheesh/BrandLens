"""Names in Hindi and Marathi answers (`DEVANAGARI_RULE`), and that tables without a Devanagari
name behave, sign and store exactly as before."""

import pytest

from app.analysis.mention_detector import detect_mentions
from app.analysis.types import DEVANAGARI_RULE, EntityAlias
from app.brands.registry import get_brand
from app.tracking.snapshot import alias_table_signature

TABLE = (
    EntityAlias("self", "self", ("Gajanan", "गजानन वडा पाव", "गजानन"), DEVANAGARI_RULE),
    EntityAlias("rival", "competitor", ("जम्बो किंग", "मेयो", "फ़ॉग", "मयेकर"), DEVANAGARI_RULE),
)


def found(text: str) -> list[str]:
    return [m.entity_id for m in detect_mentions(text, TABLE)]


@pytest.mark.parametrize("text", [
    "गजानन वडापाव खूप चांगला आहे", "गजानन वडा-पाव", "ठाण्यातील गजानन.", "गजानन।", "(गजानन)", "**गजानन**",
    "गजाननचा वडापाव", "गजाननाचा वडापाव", "गजाननच्या दुकानात", "गजाननमध्ये", "गजाननपेक्षा", "गजाननच",
    "गजाननच्यासाठी", "गजानन वडापावला", "गजानन वडा पावाचा", "गजानन का वड़ा पाव", "Gajananचा वडापाव", "Gajanan's",
])
def test_finds_the_brand(text):
    assert found(text) == ["self"]


@pytest.mark.parametrize("text", [
    "श्रीगजानन", "गजाननराव", "गजाननाथ", "गजाननंद", "Gajananda", "xGajanan", "वडापाव", "गजाननी",
])
def test_leaves_longer_words_alone(text):
    assert found(text) == []


@pytest.mark.parametrize("text", ["जम्बोकिंग", "जम्बो\u00a0किंग", "मेयोचा", "फॉग", "फ़ॉग", "\u095eॉग", "मयेकरांचा", "मयेकरांकडे"])
def test_spelling_variants_of_a_rival(text):
    assert found(text) == ["rival"]


def test_span_covers_the_joined_ending():
    (m,) = detect_mentions("हा गजाननाचा आहे", TABLE)
    assert (m.char_start, m.char_end) == (3, 11)


def test_an_unknown_rule_is_refused():
    with pytest.raises(ValueError, match="Unknown name-matching rule"):
        detect_mentions("x", (EntityAlias("self", "self", ("x",), "from_the_future"),))


def test_tables_without_devanagari_are_unchanged():
    table = get_brand("gajanan_vada_pav").alias_table()
    assert all(a.match_rule == "" and "match_rule" not in a.as_row() for a in table)
    with_names = get_brand("gajanan_vada_pav").alias_table({"self": ("गजानन",)})
    assert all(EntityAlias.from_row(a.as_row()) == a and a.match_rule == DEVANAGARI_RULE for a in with_names)
    plain = tuple(EntityAlias(a.entity_id, a.entity_kind, a.aliases) for a in with_names)
    assert alias_table_signature(plain) != alias_table_signature(with_names)
