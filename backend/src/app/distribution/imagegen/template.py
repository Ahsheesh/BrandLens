"""Offline scenes: evening light through a window, falling on a plain wall, with the shadow of a branch across it.

Always available, needs no network or key, and is fully deterministic: the same (brand, style, seed, size) gives
byte-identical PNGs. Used last in the fallback chain, for demos and tests. It fits any trade, because it shows none.

Layout awareness: the compositor puts text at the bottom (square/portrait/story/gbp) or on the left (landscape), so
the light falls at the top right and the wall behind the words stays dark and calm.
"""

from __future__ import annotations

import io
import math
import random

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from app.distribution.imagegen.palette import Palette, brand_palette

WINDOWS = ("panes", "arch", "slats", "tall")
_HALF = 2  # shadows and light are soft, so they are drawn at half size


def _down(size: tuple[int, int], top: int, bottom: int) -> Image.Image:
    """A mask that goes from `top` to `bottom` down the picture."""
    w, h = size
    col = Image.new("L", (1, h))
    col.putdata([round(top + (bottom - top) * y / max(1, h - 1)) for y in range(h)])
    return col.resize(size)


def _panes(window: str) -> list[list[tuple[float, float]]]:
    """The openings of a window, in a square from (0, 0) to (1, 1)."""
    if window == "slats":
        n, gap = 9, 0.32
        return [[(0, i / n), (1, i / n), (1, (i + 1 - gap) / n), (0, (i + 1 - gap) / n)] for i in range(n)]
    if window == "tall":
        return [[(0.0, 0), (0.44, 0), (0.44, 1), (0.0, 1)], [(0.54, 0), (0.98, 0), (0.98, 1), (0.54, 1)]]
    rows, cols, bar = (3, 2, 0.05) if window == "panes" else (2, 2, 0.045)
    panes = []
    for r in range(rows):
        for c in range(cols):
            x0, x1 = c / cols + (bar / 2 if c else 0), (c + 1) / cols - (bar / 2 if c < cols - 1 else 0)
            y0, y1 = r / rows + (bar / 2 if r else 0), (r + 1) / rows - (bar / 2 if r < rows - 1 else 0)
            if window == "arch" and r == 0:
                # The two top panes meet in a round arch.
                turn = [math.pi - k / 14 * math.pi / 2 for k in range(15)] if c == 0 else [math.pi / 2 - k / 14 * math.pi / 2 for k in range(15)]
                arc = [(0.5 + 0.5 * math.cos(t), 0.42 - 0.42 * math.sin(t)) for t in turn]
                panes.append([(x0, y1), *((min(x, x1) if c == 0 else max(x, x0), y) for x, y in arc), (x1, y1)])
            else:
                panes.append([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])
    return panes


def _branch(d: ImageDraw.ImageDraw, rng: random.Random, x: float, y: float, turn: float, unit: float, long: float, size: float) -> None:
    """A twig with leaves on both sides, drawn in full dark."""
    step = unit * 0.035
    side = 1
    for k in range(int(long / 0.035)):
        nx, ny = x + step * math.cos(turn), y + step * math.sin(turn)
        d.line((x, y, nx, ny), fill=255, width=max(1, round(unit * 0.006 * (1 - k * 0.035 / long) + 1)))
        x, y = nx, ny
        turn += rng.uniform(-0.09, 0.13)
        if k < 1:
            continue
        side = -side
        leaf = unit * size * rng.uniform(0.75, 1.15) * (1.15 - 0.5 * k * 0.035 / long)
        way = turn + side * rng.uniform(0.6, 1.05)
        wide = leaf * rng.uniform(0.17, 0.25)
        tip = (x + leaf * math.cos(way), y + leaf * math.sin(way))
        nose = []
        for s in (1, -1):
            row = []
            for i in range(1, 9):
                t = i / 9
                out = wide * math.sin(math.pi * t**0.8) * s
                row.append((x + leaf * t * math.cos(way) - out * math.sin(way), y + leaf * t * math.sin(way) + out * math.cos(way)))
            nose.append(row)
        d.polygon([(x, y), *nose[0], tip, *reversed(nose[1])], fill=255)


def _light(size: tuple[int, int], rng: random.Random, window: str, landscape: bool) -> Image.Image:
    """How much light falls where: the window's panes, slanted, softer the further they reach, behind a branch."""
    w, h = size[0] // _HALF, size[1] // _HALF
    unit = min(w, h)
    tall = h > w * 1.3
    wide_at = unit * rng.uniform(0.5, 0.6)
    high = unit * (rng.uniform(0.78, 0.9) if tall else rng.uniform(0.62, 0.74))
    x0 = w * (0.62 if landscape else 0.42) + unit * rng.uniform(-0.03, 0.05)
    y0 = h * (0.08 if tall else 0.03) - unit * 0.02
    lean, drop = rng.uniform(0.2, 0.34) * -1, rng.uniform(0.1, 0.2)
    if landscape:
        high = h * rng.uniform(0.86, 0.98)
        y0 = -h * 0.04

    def on_wall(p: tuple[float, float]) -> tuple[float, float]:
        u, v = p
        far = 1 + 0.16 * v  # it spreads a little on its way down
        return x0 + (u * far + lean * v) * wide_at + 0.1 * unit, y0 + (v + drop * u) * high

    panes = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(panes)
    for pane in _panes(window):
        d.polygon([on_wall(p) for p in pane], fill=255)
    near = panes.filter(ImageFilter.GaussianBlur(unit * 0.005))
    far = panes.filter(ImageFilter.GaussianBlur(unit * 0.02))
    light = Image.composite(near, far, _down((w, h), 255, 0))

    leaves = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(leaves)
    for _ in range(rng.choice((2, 3))):
        _branch(d, rng, w * rng.uniform(0.96, 1.04), h * rng.uniform(0.02, 0.34), math.pi * rng.uniform(0.86, 1.02), unit, rng.uniform(0.42, 0.62), rng.uniform(0.1, 0.14))
    leaves = Image.blend(leaves.filter(ImageFilter.GaussianBlur(unit * 0.007)), leaves.filter(ImageFilter.GaussianBlur(unit * 0.022)), 0.45)
    light = ImageChops.multiply(light, leaves.point(lambda v: 255 - round(v * 0.86)))
    # It gives out towards the floor.
    light = ImageChops.multiply(light, _down((w, h), 255, 96 if tall or landscape else 70))
    return light


def _plaster(size: tuple[int, int], rng: random.Random) -> Image.Image:
    """A wall is never quite even: two sizes of soft unevenness round the middle grey."""
    out = Image.new("L", size, 128)
    for cells, amount in ((7, 5.0), (90, 2.2)):
        w = cells
        h = max(2, round(cells * size[1] / size[0]))
        noise = Image.new("L", (w, h))
        noise.putdata([max(0, min(255, int(128 + rng.gauss(0, amount)))) for _ in range(w * h)])
        out = ImageChops.add(out, noise.resize(size, Image.Resampling.BICUBIC), scale=1.0, offset=-128)
    return out


def _over(img: Image.Image, grey: Image.Image) -> Image.Image:
    return ImageChops.add(img, Image.merge("RGB", (grey, grey, grey)), scale=1.0, offset=-128)


def _grain(size: tuple[int, int], rng: random.Random, amount: float = 4.0) -> Image.Image:
    tile = Image.new("L", (256, 256))
    tile.putdata([max(0, min(255, int(128 + rng.gauss(0, amount)))) for _ in range(256 * 256)])
    noise = Image.new("L", size)
    for x in range(0, size[0], 256):
        for y in range(0, size[1], 256):
            noise.paste(tile, (x, y))
    return noise


def _corners(size: tuple[int, int], pal: Palette) -> Image.Image:
    mask = Image.radial_gradient("L").resize(size, Image.Resampling.BICUBIC)
    strength = 60 if pal.light_scene else 150
    return mask.point(lambda v: min(255, max(0, v - 90) * strength // 165))


def render_scene(size: tuple[int, int], *, brand_name: str, style: str | None, seed: int) -> Image.Image:
    rng = random.Random(seed)
    pal = brand_palette(brand_name, style)
    landscape = size[0] > size[1] * 1.4
    light = _light(size, rng, WINDOWS[rng.randrange(len(WINDOWS))], landscape)

    # What the light throws back lies over the wall round it.
    small = light.resize((64, max(2, round(64 * size[1] / size[0]))), Image.Resampling.BOX)
    bounce = small.filter(ImageFilter.GaussianBlur(9)).resize(size, Image.Resampling.BICUBIC)
    img = Image.composite(Image.new("RGB", size, pal.wall_near), Image.new("RGB", size, pal.wall), bounce.point(lambda v: min(255, round(v * 2.1))))
    img = _over(img, _plaster(size, rng))
    img = Image.composite(Image.new("RGB", size, pal.lit), img, light.resize(size, Image.Resampling.BICUBIC).point(lambda v: round(v * 0.94)))
    img = Image.composite(Image.new("RGB", size, pal.shade), img, _corners(size, pal))
    return _over(img, _grain(size, rng))


class TemplateProvider:
    """Offline provider; never fails. Ignores the prompt text (it only seeds variety)."""

    name = "template"

    def generate(
        self,
        prompt: str,
        size: tuple[int, int],
        seed: int | None,
        *,
        brand_name: str = "",
        style: str | None = None,
    ) -> bytes:
        img = render_scene(size, brand_name=brand_name, style=style, seed=seed or 0)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()
