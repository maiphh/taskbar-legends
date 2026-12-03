#!/usr/bin/env python3
"""Research contact sheets for Taskbar Legends rune/relic art. No game code changes."""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
import math
import colorsys

ROOT = Path(__file__).resolve().parents[1]
UNP = ROOT / "art-src" / "runes"
OUT = ROOT / "public" / "assets" / "runes"
FONT_PATH = ROOT / "public" / "fonts" / "Galmuri11.ttf"
FONT_BOLD = ROOT / "public" / "fonts" / "Galmuri11-Bold.ttf"

BG = (18, 16, 22, 255)
PANEL = (28, 26, 34, 255)
CELL_BG = (12, 10, 16, 255)
LABEL = (220, 214, 200, 255)
MUTED = (150, 144, 132, 255)
ACCENT = (232, 196, 96, 255)
RULE = (56, 50, 62, 255)
GOOD = (140, 196, 140, 255)

# Official Arcanum blank_1 palette
PAL = {
    "hi": (123, 125, 137),
    "mid": (91, 93, 102),
    "shade": (64, 66, 71),
    "deep": (36, 38, 40),
    "ink": (0, 0, 0),
}
# Official gold overlay from Alchemical example 1
GOLD = (202, 171, 86)
GOLD_INK = (23, 23, 26)
# Game rarity tokens
RARE_FRAME = (141, 191, 227)  # #8dbfe3
RARE_HERO = (74, 134, 232)    # #4a86e8
LEG_FRAME = (233, 189, 104)   # #e9bd68
LEG_HERO = (232, 180, 74)     # #e8b44a

SETS = [
    # name, alchemical tile index (0-74), short tag
    ("Swift", 40, "arrow"),      # sagittarius arrow
    ("Might", 15, "mars"),       # mars / war
    ("Ward", 5, "triangle"),     # upright triangle
    ("Fury", 7, "star"),         # star
    ("Vigor", 14, "sun"),        # sun
    ("Focus", 22, "reticle"),    # cross in circle
    ("Leech", 49, "hook"),       # coiled hook
    ("Bastion", 28, "tower"),    # stacked marks
]
SHAPES = ("pebble", "tablet", "hex")
RARITIES = ("common", "rare", "legendary")


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    p = FONT_BOLD if bold and FONT_BOLD.exists() else FONT_PATH
    if p.exists():
        return ImageFont.truetype(str(p), size)
    return ImageFont.load_default()


def up(im: Image.Image, scale: int) -> Image.Image:
    return im.resize((im.width * scale, im.height * scale), Image.NEAREST)


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def tint_palette(rarity: str) -> dict[str, tuple[int, int, int]]:
    """Keep Arcanum value structure, shift chroma toward rarity colour."""
    if rarity == "common":
        return dict(PAL)
    if rarity == "rare":
        # cool steel-blue stone
        return {
            "hi": (168, 186, 214),
            "mid": (86, 108, 138),
            "shade": (52, 68, 92),
            "deep": (28, 36, 50),
            "ink": (8, 10, 16),
        }
    if rarity == "epic":
        return {"hi": (191, 161, 224), "mid": (105, 77, 138), "shade": (68, 48, 95), "deep": (38, 27, 56), "ink": (14, 9, 23)}
    # legendary: warm gold-veined stone
    return {
        "hi": (214, 188, 126),
        "mid": (126, 104, 64),
        "shade": (86, 68, 40),
        "deep": (48, 36, 20),
        "ink": (16, 10, 4),
    }


def shape_mask(kind: str, size: int = 32) -> Image.Image:
    """Opaque silhouette, same visual weight as Arcanum's 32px oval."""
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    if size == 32:
        if kind == "pebble":
            # Match Arcanum blank_1 bbox ~ (2,1)-(28,29), slightly tilted oval
            d.ellipse((2, 1, 28, 29), fill=255)
        elif kind == "tablet":
            d.rounded_rectangle((3, 2, 28, 29), radius=4, fill=255)
        else:  # hex, pointy top (SW-like slot)
            cx, cy, r = 15, 15, 13
            pts = []
            for i in range(6):
                a = math.radians(-90 + i * 60)
                pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
            d.polygon(pts, fill=255)
    else:  # 16
        if kind == "pebble":
            d.ellipse((1, 0, 14, 15), fill=255)
        elif kind == "tablet":
            d.rounded_rectangle((1, 1, 14, 14), radius=2, fill=255)
        else:
            cx, cy, r = 7.5, 7.5, 6.5
            pts = []
            for i in range(6):
                a = math.radians(-90 + i * 60)
                pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
            d.polygon(pts, fill=255)
    return m



def remap_colors(im: Image.Image, pal: dict[str, tuple[int, int, int]], rarity: str) -> Image.Image:
    """Remap Arcanum's 5 greys onto a rarity palette. Common stays original."""
    if rarity == "common":
        return im.copy()
    src = {
        (123, 125, 137): pal["hi"],
        (91, 93, 102): pal["mid"],
        (64, 66, 71): pal["shade"],
        (36, 38, 40): pal["deep"],
        (0, 0, 0): pal["ink"],
    }
    out = im.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            p = px[x, y]
            if p[3] == 0:
                continue
            rgb = (p[0], p[1], p[2])
            if rgb in src:
                px[x, y] = (*src[rgb], p[3])
    return out


def shade_stone(mask: Image.Image, pal: dict[str, tuple[int, int, int]]) -> Image.Image:
    """Arcanum-like banding: mostly mid, a small NW highlight, SE shade, 1px ink outline."""
    w, h = mask.size
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    mp, op = mask.load(), out.load()

    def opaque(x, y):
        return 0 <= x < w and 0 <= y < h and mp[x, y] > 0

    def is_edge(x, y):
        if not opaque(x, y):
            return False
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            if not opaque(x + dx, y + dy):
                return True
        return False

    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    for y in range(h):
        for x in range(w):
            if not opaque(x, y):
                continue
            if is_edge(x, y):
                op[x, y] = (*pal["ink"], 255)
                continue
            # default body is mid (Arcanum blank_1 is ~59% mid)
            col = pal["mid"]
            # lighting axis, NW bright / SE dark, used only for the rim
            light = -(x - cx) / max(cx, 1) * 0.5 - (y - cy) / max(cy, 1) * 0.8
            nw_rim = (is_edge(x - 1, y) or is_edge(x, y - 1) or is_edge(x - 1, y - 1))
            se_rim = (is_edge(x + 1, y) or is_edge(x, y + 1) or is_edge(x + 1, y + 1))
            if nw_rim and light > 0.05:
                col = pal["hi"]
            elif se_rim and light < -0.05:
                col = pal["deep"] if light < -0.55 else pal["shade"]
            op[x, y] = (*col, 255)
    return out


def real_pebble(rarity: str, size: int = 32) -> Image.Image:
    """Use the hand-pixel Arcanum blank as the oval slot, tinted by rarity."""
    src = Image.open(UNP / "arcanum" / "runestone_blank_1.png").convert("RGBA")
    pal = tint_palette(rarity)
    stone = remap_colors(src, pal, rarity)
    if size == 32:
        return stone
    return stone.resize((size, size), Image.NEAREST)


def load_glyph(index: int, style: str) -> Image.Image:
    """style: white (0-74), border (75-149), gold (150-224)."""
    src = UNP / "alchemical"
    offset = {"white": 0, "border": 75, "gold": 150}[style]
    return Image.open(src / f"tile{index + offset:03d}.png").convert("RGBA")


def glyph_body(glyph: Image.Image) -> Image.Image:
    """Binary mask of the glyph, ignoring anti-aliased fringe."""
    g = glyph.convert("RGBA")
    m = Image.new("L", g.size, 0)
    gp, mp = g.load(), m.load()
    for y in range(g.height):
        for x in range(g.width):
            if gp[x, y][3] >= 128:
                mp[x, y] = 255
    return m


def outline_glyph(body: Image.Image, fill: tuple[int, int, int], ink: tuple[int, int, int]) -> Image.Image:
    """Official style: solid fill + 4-neighbour dark outline."""
    w, h = body.size
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    bp, op = body.load(), out.load()
    for y in range(h):
        for x in range(w):
            if bp[x, y]:
                op[x, y] = (*fill, 255)
                continue
            for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and bp[nx, ny]:
                    op[x, y] = (*ink, 255)
                    break
    return out


def glyph_offset(stone: Image.Image, glyph: Image.Image) -> tuple[int, int]:
    bbox = stone.getbbox()
    if not bbox:
        return (0, 0)
    sx = bbox[0] + (bbox[2] - bbox[0] - glyph.width) // 2
    sy = bbox[1] + (bbox[3] - bbox[1] - glyph.height) // 2
    return sx, sy


def stamp(stone: Image.Image, marked: Image.Image, pal: dict) -> Image.Image:
    """Stamp a prepared glyph onto the stone, never overwriting the outer ink outline."""
    out = stone.copy()
    ox, oy = glyph_offset(stone, marked)
    sp, gp, op = stone.load(), marked.load(), out.load()
    sw, sh = stone.size
    for y in range(marked.height):
        for x in range(marked.width):
            p = gp[x, y]
            if p[3] < 80:
                continue
            sx, sy = x + ox, y + oy
            if not (0 <= sx < sw and 0 <= sy < sh) or sp[sx, sy][3] == 0:
                continue
            if sp[sx, sy][:3] == pal["ink"]:
                continue
            op[sx, sy] = (p[0], p[1], p[2], 255)
    return out


def compose_rune(shape: str, rarity: str, glyph_index: int, size: int = 32) -> Image.Image:
    pal = tint_palette(rarity)
    if shape == "pebble":
        stone = real_pebble(rarity, size)
    else:
        stone = shade_stone(shape_mask(shape, size), pal)
    # Glyph: always start from the white 16x16 mark (clean body).
    body = glyph_body(load_glyph(glyph_index, "white"))
    if size == 16:
        body = body.resize((10, 10), Image.NEAREST)
    if rarity == "common":
        # Official etched look: a slightly lighter inlay + dark groove.
        face = tuple(min(255, pal["mid"][i] + 22) for i in range(3))
        ink = pal["ink"] if size == 16 else (23, 23, 26)
        marked = outline_glyph(body, face, ink)
    elif rarity == "rare":
        marked = outline_glyph(body, (220, 232, 246), (16, 22, 36))
    else:
        marked = outline_glyph(body, GOLD, GOLD_INK)
    return stamp(stone, marked, pal)



def main():
    OUT.mkdir(parents=True, exist_ok=True)
    sheet_dir = ROOT / "docs" / "screenshots" / "runes"
    sheet_dir.mkdir(parents=True, exist_ok=True)
    rarities = ("common", "rare", "epic", "legendary")
    for shape in SHAPES:
        stone = real_pebble("common") if shape == "pebble" else shade_stone(shape_mask(shape), tint_palette("common"))
        outline = Image.new("RGBA", stone.size)
        outline.putalpha(stone.getchannel("A"))
        px = outline.load()
        for y in range(32):
            for x in range(32):
                if px[x, y][3]: px[x, y] = (70, 73, 83, 125)
        outline.save(OUT / f"empty-{shape}.png")
    sheet = Image.new("RGBA", (760, 8 * 92 + 74), BG)
    draw = ImageDraw.Draw(sheet)
    draw.text((18, 10), "Taskbar Legends - rune icons (CC0: Idylwild Arcanum + Alchemical Codex)", font=font(13), fill=LABEL)
    for col, (shape, rarity) in enumerate((shape, rarity) for shape in SHAPES for rarity in rarities):
        draw.text((100 + col * 54, 44), shape[:1].upper() + rarity[:1].upper(), font=font(10), fill=MUTED)
    for row, (name, index, _) in enumerate(SETS):
        y = 72 + row * 92
        draw.text((12, y+18), name, font=font(12), fill=LABEL)
        for col, (shape, rarity) in enumerate((shape, rarity) for shape in SHAPES for rarity in rarities):
            rune = compose_rune(shape, rarity, index)
            rune.save(OUT / f"{name.lower()}-{shape}-{rarity}.png")
            sheet.alpha_composite(up(rune, 2), (98 + col * 54, y))
    sheet.save(sheet_dir / "rune-icon-sheet.png")

if __name__ == "__main__": main()
