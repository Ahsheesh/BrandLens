"""A small gazetteer for Truth Check — pure data plus lookups, no I/O.

It exists so that "located in Dadar" can be called wrong for a shop in Thane without an LLM.
Each place maps to the place that contains it; `None` marks a region head (a big city whose
name people also use loosely for everything around it). A place that isn't listed here is
never called wrong: Truth Check reports such a claim as "can't tell".
"""

from __future__ import annotations

import re
from functools import cache

_MUMBAI = (
    "Andheri", "Antop Hill", "Bandra", "Bhandup", "Borivali", "Breach Candy", "Byculla", "Charni Road", "Chembur",
    "Chinchpokli", "Churchgate", "Colaba", "Cuffe Parade", "Cumbala Hill", "Currey Road", "Dadar", "Dahisar",
    "Dharavi", "Dongri", "Fort", "Ghatkopar", "Girgaon", "Goregaon", "Govandi", "Grant Road", "Jogeshwari", "Juhu",
    "Kandivali", "Kanjurmarg", "Khar", "Kurla", "Lalbaug", "Lokhandwala", "Lower Parel", "Mahalaxmi", "Mahim",
    "Malabar Hill", "Malad", "Marine Lines", "Matunga", "Mulund", "Mumbai Central", "Nariman Point", "Parel",
    "Powai", "Prabhadevi", "Santacruz", "Sewri", "Sion", "Tardeo", "Vikhroli", "Vile Parle", "Wadala", "Worli",
    "Kalyan", "Dombivli", "Ulhasnagar", "Ambernath", "Badlapur", "Mira Road", "Bhayandar", "Vasai", "Virar",
    "Nallasopara", "Bhiwandi", "Panvel", "Thane", "Navi Mumbai",
)
_PUNE = (
    "Kothrud", "Shivajinagar", "Koregaon Park", "Swargate", "Hadapsar", "Viman Nagar", "Baner", "Aundh", "Hinjewadi",
    "Wakad", "Deccan Gymkhana", "FC Road", "Camp", "Katraj", "Kharadi", "Pimpri", "Chinchwad", "Sadashiv Peth",
)
_HEADS = (
    "Mumbai", "Pune", "Delhi", "Bengaluru", "Hyderabad", "Chennai", "Kolkata", "Ahmedabad", "Surat", "Jaipur",
    "Lucknow", "Kanpur", "Nagpur", "Indore", "Bhopal", "Nashik", "Aurangabad", "Kolhapur", "Solapur", "Sangli",
    "Satara", "Ratnagiri", "Vadodara", "Rajkot", "Goa", "Kochi", "Coimbatore", "Mysuru", "Visakhapatnam", "Patna",
    "Ranchi", "Chandigarh", "Amritsar", "Ludhiana", "Dehradun", "Guwahati", "Bhubaneswar", "Raipur", "Varanasi",
)

PARENT: dict[str, str | None] = {
    **dict.fromkeys(_HEADS),
    **dict.fromkeys(_MUMBAI, "Mumbai"),
    **dict.fromkeys(_PUNE, "Pune"),
    **dict.fromkeys(("Naupada", "Kopri", "Ghodbunder Road", "Vartak Nagar", "Majiwada", "Wagle Estate", "Kalwa"), "Thane"),
    **dict.fromkeys(("Vashi", "Nerul", "Belapur", "Kharghar", "Airoli", "Ghansoli", "Kopar Khairane", "Sanpada"), "Navi Mumbai"),
    **dict.fromkeys(("Noida", "Gurugram", "Ghaziabad", "Faridabad", "Connaught Place", "Karol Bagh", "Lajpat Nagar"), "Delhi"),
    "Shivaji Park": "Dadar",
    "CSMT": "Fort",
    "Bandra Kurla Complex": "Bandra",
}
# Other spellings and names in common use.
ALIASES: dict[str, str] = {
    "Bombay": "Mumbai", "Poona": "Pune", "New Delhi": "Delhi", "Bangalore": "Bengaluru", "Madras": "Chennai",
    "Calcutta": "Kolkata", "Mysore": "Mysuru", "Cochin": "Kochi", "Vizag": "Visakhapatnam", "Baroda": "Vadodara",
    "Nasik": "Nashik", "Gurgaon": "Gurugram", "CST": "CSMT", "Victoria Terminus": "CSMT", "Dombivali": "Dombivli",
    "Girgaum": "Girgaon", "Santa Cruz": "Santacruz", "Parle": "Vile Parle", "BKC": "Bandra Kurla Complex",
    "Ghodbunder": "Ghodbunder Road", "Chhatrapati Sambhajinagar": "Aurangabad",
}

# Longest first, so "Navi Mumbai" and "Mumbai Central" win over "Mumbai". Case-sensitive on
# purpose: "Fort" is a place, "fort" and "camp" are words.
_PATTERN = re.compile(
    r"(?<!\w)(" + "|".join(re.escape(n) for n in sorted([*PARENT, *ALIASES], key=len, reverse=True)) + r")(?!\w)"
)


def find_places(text: str) -> list[tuple[int, int, str]]:
    """(start, end, canonical place) for every known place named in `text`."""
    return [(m.start(), m.end(), ALIASES.get(m.group(1), m.group(1))) for m in _PATTERN.finditer(text)]


@cache
def ancestors(place: str) -> tuple[str, ...]:
    """The place itself and everything that contains it, innermost first."""
    chain = [place]
    while (parent := PARENT.get(chain[-1])) is not None:
        chain.append(parent)
    return tuple(chain)


def is_region_head(place: str) -> bool:
    return PARENT.get(place, "") is None


def region(place: str) -> str:
    return ancestors(place)[-1]
