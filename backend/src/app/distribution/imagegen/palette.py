"""A brand's colours for the pictures we draw ourselves: a wall, the evening light on it, and one for the name.

Picked by hand and shared out by the brand's name, so a brand keeps its colours from post to post. Used by the offline
scenes and by the compositor (name, monogram), which also sets words on pictures from hosted models.
"""

from __future__ import annotations

import colorsys
from dataclasses import dataclass

from app.distribution.imagegen.base import stable_seed

RGB = tuple[int, int, int]


@dataclass(frozen=True)
class Palette:
    wall: RGB  # the wall in the dark
    wall_near: RGB  # the wall close to the light
    lit: RGB  # the wall where the light falls
    words: RGB  # the monogram and the name, always on the shade
    shade: RGB  # near-black with a little of the wall in it: behind the words, and in the corners
    light_scene: bool = False  # a pale wall (the "minimal" style)


def _rgb(hex_: str) -> RGB:
    return int(hex_[0:2], 16), int(hex_[2:4], 16), int(hex_[4:6], 16)


# wall, nearer the light, in the light, the name
_WALLS: dict[str, tuple[str, str, str, str]] = {
    "pine": ("14261c", "244433", "cfc47c", "e9b95f"),
    "umber": ("2a1a10", "4d301c", "f0b56c", "f0bf6d"),
    "slate": ("1a2229", "2f3f4a", "d8cfae", "e8bd74"),
    "oxblood": ("2c1213", "532323", "eba372", "f1b978"),
    "clay": ("35190f", "643320", "f5b67c", "f5c98a"),
    "ink": ("141a28", "25324b", "cfc9b8", "e5b867"),
    "moss": ("22250f", "3f441f", "dccb74", "efc364"),
    "plum": ("251523", "452a3f", "e0a88c", "eeb680"),
    "ochre": ("33220a", "614316", "f8c767", "f7d28c"),
    "teak": ("26190f", "4c3721", "f2c27e", "efc27c"),
}
_STYLES: dict[str, tuple[str, ...]] = {
    "warm": ("umber", "clay", "oxblood", "ochre", "teak"),
    "festive": ("oxblood", "clay", "ochre", "plum"),
    "dark": ("ink", "slate", "pine", "umber"),
}


def _turned(c: RGB, hue: float, sat: float = 1.0, light: float = 1.0) -> RGB:
    """The same colour, its hue a few degrees on."""
    h, lum, s = colorsys.rgb_to_hls(*(v / 255 for v in c))
    r, g, b = colorsys.hls_to_rgb((h + hue) % 1.0, min(1.0, lum * light), min(1.0, s * sat))
    return round(r * 255), round(g * 255), round(b * 255)


def brand_palette(brand_name: str, style: str | None = None) -> Palette:
    seed = stable_seed("palette", (brand_name or "brand").strip().casefold())
    style_key = (style or "").strip().lower()
    names = _STYLES.get(style_key, tuple(_WALLS))
    wall, near, lit, words = (_rgb(c) for c in _WALLS[names[seed % len(names)]])
    hue = ((seed >> 9) % 11 - 5) / 360  # brands that share a wall still differ a little
    if style_key == "minimal":
        return Palette(
            wall=_turned(lit, hue, 0.42, 1.28),
            wall_near=_turned(lit, hue, 0.4, 1.38),
            lit=(255, 249, 236),
            words=_turned(words, hue / 2),
            shade=_turned(wall, hue, 1.0, 0.7),
            light_scene=True,
        )
    sat, light = {"vibrant": (1.35, 1.12), "festive": (1.25, 1.1), "dark": (0.85, 0.72)}.get(style_key, (1.0, 1.0))
    return Palette(
        wall=_turned(wall, hue, sat, light),
        wall_near=_turned(near, hue, sat, light),
        lit=_turned(lit, hue, sat),
        words=_turned(words, hue / 2),
        shade=_turned(wall, hue, 0.9, 0.42),
    )
