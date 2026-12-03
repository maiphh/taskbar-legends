#!/usr/bin/env python3
"""Research contact sheets for Taskbar Legends rune/relic art. No game code changes."""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
import math
import colorsys

ROOT = Path("/workspace/research/rune-art")
UNP = ROOT / "downloads" / "unpacked"
PREV = ROOT / "downloads" / "previews"
VIEW = ROOT / "view"
OUT = ROOT
FONT_PATH = Path("/workspace/tl-turns/public/fonts/Galmuri11.ttf")
FONT_BOLD = Path("/workspace/tl-turns/public/fonts/Galmuri11-Bold.ttf")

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
    src = Image.open(UNP / "idylwilds_arcanum" / "runestone_blank_1.png").convert("RGBA")
    pal = tint_palette(rarity)
    stone = remap_colors(src, pal, rarity)
    if size == 32:
        return stone
    return stone.resize((size, size), Image.NEAREST)


def load_glyph(index: int, style: str) -> Image.Image:
    """style: white (0-74), border (75-149), gold (150-224)."""
    src = UNP / "idylwilds_alchemical_codex"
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


def panel(draw, box, fill=PANEL):
    draw.rectangle(box, fill=fill)


def text(draw, xy, s, size=12, fill=LABEL, bold=False):
    draw.text(xy, s, font=font(size, bold), fill=fill)


def measure(s, size=12, bold=False):
    f = font(size, bold)
    b = f.getbbox(s)
    return b[2] - b[0], b[3] - b[1]


def paste_cell(canvas, im, xy, pad=2, bg=CELL_BG):
    w, h = im.size
    cell = Image.new("RGBA", (w + pad * 2, h + pad * 2), bg)
    cell.alpha_composite(im, (pad, pad))
    canvas.alpha_composite(cell, xy)
    return w + pad * 2, h + pad * 2


def build_contact_runes():
    scale32, scale16 = 4, 4
    icon32, icon16 = 32 * scale32, 16 * scale16  # 128 and 64
    gap, pad = 6, 8
    left = 14
    header_h = 86
    # section 1: 8 rows x (3 shapes * 3 rarities) at 32px * 4
    col_w = icon32 + pad * 2 + 4
    group_gap = 14
    # 3 rarity groups of 3 shapes
    grid_w = 3 * (3 * col_w + group_gap) + left + 20
    row_h = icon32 + 28
    sec1_h = 22 + 8 * row_h
    # section 2: 16px native + 32→16 downscale comparison for 2 sets? Better: all 8 at 16 native, plus one downscale strip
    sec2_h = 48 + 8 * (icon16 + 22) + 80
    # section 3: official examples + merchant-shade comparison
    sec3_h = 200
    width = max(grid_w, 1100)
    height = header_h + sec1_h + 36 + sec2_h + sec3_h + 160
    canvas = Image.new("RGBA", (width, height), BG)
    d = ImageDraw.Draw(canvas)

    text(d, (left, 10), "Taskbar Legends — rune kit mock", 18, ACCENT, True)
    text(d, (left, 32), "Arcanum-style 32x32 stone bases (3 slot shapes) + Idylwild Alchemical Codex glyphs (CC0).", 12, LABEL)
    text(d, (left, 48), "Sets keep unique weapons free. Rune layer carries set bonuses: shape = slot, tint = rarity, glyph = set.", 12, MUTED)
    text(d, (left, 64), "Common = etched glyph. Rare = steel-blue stone, pale glyph. Legendary = gold stone, official gold overlay.", 12, MUTED)

    y = header_h
    # column headers
    x = left + 86
    for ri, rarity in enumerate(RARITIES):
        gx = x + ri * (3 * col_w + group_gap)
        text(d, (gx, y), rarity.upper(), 11, ACCENT, True)
        for si, shape in enumerate(SHAPES):
            text(d, (gx + si * col_w, y + 14), shape, 10, MUTED)
    y += 30

    cache32 = {}
    cache16 = {}
    for name, idx, tag in SETS:
        text(d, (left, y + icon32 // 2 - 6), name, 13, LABEL, True)
        x = left + 86
        for ri, rarity in enumerate(RARITIES):
            for si, shape in enumerate(SHAPES):
                im = compose_rune(shape, rarity, idx, 32)
                cache32[(name, shape, rarity)] = im
                paste_cell(canvas, up(im, scale32), (x, y), pad=3)
                x += col_w
            x += group_gap
        y += row_h

    y += 10
    d.line((left, y, width - 20, y), fill=RULE)
    y += 8
    text(d, (left, y), "At 16x16 (our current icon size)  —  too tight. Keep runes at 32x32.", 14, ACCENT, True)
    y += 18
    text(d, (left, y), "32x32 shown at 2x matches the on-screen size of our current 16px icons at 4x, and stays readable. Native 16 and 32→16 downscales smear the glyph.", 11, MUTED)
    y += 20
    # Recommended display: 32px at 2x, two rows of 4 sets so it fits the sheet width.
    text(d, (left, y), "Recommended: 32px @ 2x  (legendary, all 3 slot shapes)", 11, GOOD, True)
    y += 16
    cell = 32 * 2 + 8
    group = 3 * cell + 18
    for row_i in range(2):
        batch = SETS[row_i * 4:(row_i + 1) * 4]
        x = left
        for name, idx, tag in batch:
            text(d, (x, y), name, 10, MUTED)
            x += group
        y += 14
        x = left
        for name, idx, tag in batch:
            for shape in SHAPES:
                im = cache32[(name, shape, "legendary")]
                paste_cell(canvas, up(im, 2), (x, y), pad=1)
                x += cell
            x += 18
        y += 32 * 2 + 14

    # two blocks side by side
    block_label_w = 70
    x0 = left
    text(d, (x0 + block_label_w, y), "Native 16", 11, GOOD, True)
    text(d, (x0 + block_label_w + 3 * (icon16 + 10) + 40 + 3 * (icon16 + 10) + 20, y), "", 11, MUTED)
    # actually place native 16 grid (sets x 3 shapes, legendary only? or one rarity per... show rare mid as representative plus note)
    # Show all 8 sets, 3 shapes, at common/rare/legendary would be huge. Show legendary + common for all shapes, two columns.
    y += 16
    text(d, (x0 + block_label_w, y), "COMMON  (native 16)", 10, MUTED)
    text(d, (x0 + block_label_w + 3 * (icon16 + 8) + 36, y), "LEGENDARY  (native 16)", 10, MUTED)
    text(d, (x0 + block_label_w + 6 * (icon16 + 8) + 72, y), "LEGENDARY  (32→16 downscale)", 10, MUTED)
    y += 14
    y16 = y
    for name, idx, tag in SETS:
        text(d, (x0, y16 + 18), name, 11, LABEL)
        x = x0 + block_label_w
        for rarity, extra in (("common", 0), ("legendary", 0)):
            for shape in SHAPES:
                im = compose_rune(shape, rarity, idx, 16)
                cache16[(name, shape, rarity)] = im
                paste_cell(canvas, up(im, scale16), (x, y16), pad=2)
                x += icon16 + 8
            x += 28
        # downscale 32 legendary
        for shape in SHAPES:
            im32 = cache32[(name, shape, "legendary")]
            im = im32.resize((16, 16), Image.NEAREST)
            paste_cell(canvas, up(im, scale16), (x, y16), pad=2)
            x += icon16 + 8
        y16 += icon16 + 10

    y = y16 + 12
    d.line((left, y, width - 20, y), fill=RULE)
    y += 10
    text(d, (left, y), "References  (official composites and our current 16px icons, all at 4x)", 14, ACCENT, True)
    y += 20
    # official alchemical examples
    ex_dir = UNP / "idylwilds_alchemical_codex"
    refs = [
        (ex_dir / "blank_runestone_example.png", "Idylwild blank"),
        (ex_dir / "runestone_example_1.png", "official gold"),
        (ex_dir / "runestone_example_2.png", "official etched"),
        (ex_dir / "runestone_example_3.png", "official pale"),
    ]
    x = left
    for p, lab in refs:
        im = Image.open(p).convert("RGBA")
        paste_cell(canvas, up(im, 4), (x, y), pad=3)
        text(d, (x, y + 32 * 4 + 8), lab, 10, MUTED)
        x += 32 * 4 + 24
    # arcanum blanks
    arc = UNP / "idylwilds_arcanum"
    for i in range(1, 5):
        im = Image.open(arc / f"runestone_blank_{i}.png").convert("RGBA")
        paste_cell(canvas, up(im, 4), (x, y), pad=3)
        text(d, (x, y + 32 * 4 + 8), f"blank {i}", 10, MUTED)
        x += 32 * 4 + 16
    # merchant-shade icons
    ms = Path("/workspace/tl-turns/public/ui")
    for name in ("icon-sword.png", "icon-armor.png", "icon-potion.png"):
        p = ms / name
        if not p.exists():
            p = Path("/workspace/research/gear-art/current") / name.replace(".png", "@4x.png")
            if p.exists():
                im = Image.open(p).convert("RGBA")
                # already 4x?
                paste_cell(canvas, im if im.size[0] >= 48 else up(im, 4), (x, y + 32), pad=3)
                text(d, (x, y + 32 * 4 + 8), name.replace("icon-", "").replace(".png", "") + " (ours)", 10, MUTED)
                x += 16 * 4 + 20
                continue
        if p.exists():
            im = Image.open(p).convert("RGBA")
            if im.size[0] <= 16:
                im = up(im, 4)
            paste_cell(canvas, im, (x, y + (128 - im.size[1]) // 2), pad=3)
            text(d, (x, y + 32 * 4 + 8), "our " + name.replace("icon-", "").replace(".png", ""), 10, MUTED)
            x += max(im.size[0], 64) + 20

    # trim excess empty bottom if any — keep as is
    canvas.save(OUT / "contact-runes.png")
    print("wrote", OUT / "contact-runes.png", canvas.size)
    return canvas


def thumb(im: Image.Image, max_w: int, max_h: int, nearest=False) -> Image.Image:
    im = im.convert("RGBA")
    sc = min(max_w / im.width, max_h / im.height, 4 if nearest else 1)
    if nearest and sc >= 1:
        sc = min(int(sc), 4) if sc >= 2 else sc
        if sc >= 2:
            return im.resize((im.width * int(sc), im.height * int(sc)), Image.NEAREST)
    nw, nh = max(1, int(im.width * min(max_w / im.width, max_h / im.height))), max(1, int(im.height * min(max_w / im.width, max_h / im.height)))
    return im.resize((nw, nh), Image.NEAREST if nearest else Image.LANCZOS)


def build_contact_packs():
    width = 1400
    # We'll build incrementally by composing sections then stacking
    sections: list[Image.Image] = []

    def header_banner():
        h = 78
        im = Image.new("RGBA", (width, h), BG)
        d = ImageDraw.Draw(im)
        text(d, (16, 10), "Taskbar Legends — rune pack candidates", 18, ACCENT, True)
        text(d, (16, 32), "Licenses checked on the source page. CC0 unless noted. No NC / ND / custom packs.", 12, LABEL)
        text(d, (16, 50), "Recommended route is the kit: Idylwild Arcanum blanks + Alchemical / Runic Codex glyphs. See contact-runes.png.", 12, MUTED)
        return im

    sections.append(header_banner())

    def pack_section(title, meta, body: Image.Image, verdict, verdict_color=GOOD):
        top = 56 + (18 if meta else 0)
        h = top + body.height + 36
        im = Image.new("RGBA", (width, h), BG)
        d = ImageDraw.Draw(im)
        d.rectangle((10, 4, width - 10, h - 6), fill=PANEL)
        text(d, (20, 10), title, 14, ACCENT, True)
        # wrap meta
        yy = 30
        for line in meta.split("\n"):
            text(d, (20, yy), line, 11, LABEL)
            yy += 14
        im.alpha_composite(body, (20, top))
        text(d, (20, top + body.height + 8), verdict, 11, verdict_color)
        return im

    # --- 1 Arcanum stones ---
    arc = UNP / "idylwilds_arcanum"
    row = Image.new("RGBA", (width - 40, 32 * 5 + 28), (0, 0, 0, 0))
    d = ImageDraw.Draw(row)
    x = 0
    names = [f"runestone_blank_{i}.png" for i in range(1, 5)] + [
        "runestone_fire.png", "runestone_water.png", "runestone_air.png", "runestone_earth.png"
    ]
    labels = ["blank 1", "blank 2", "blank 3", "blank 4", "fire", "water", "air", "earth"]
    for fn, lab in zip(names, labels):
        im = up(Image.open(arc / fn).convert("RGBA"), 4)
        row.alpha_composite(im, (x, 0))
        d.text((x, 32 * 4 + 4), lab, font=font(10), fill=MUTED)
        x += 32 * 4 + 12
    sections.append(pack_section(
        "1. Idylwild's Arcanum  —  blank + element runestones",
        "CC0 (OGA + itch, credit optional). 50 icons at 32x32, incl. 4 blank stones (made for overlays) and 4 etched element stones. https://opengameart.org/content/idylwilds-arcanum  https://idylwild.itch.io/idylwilds-arcanum",
        row,
        "Best bases. Hand-pixel, 1px ink, same weight as our UI. Only one silhouette (oval pebble) — slot shapes need a short script, as in the kit mock.",
        GOOD,
    ))

    # --- 2 official overlay examples + alchemical glyphs ---
    ex = UNP / "idylwilds_alchemical_codex"
    row = Image.new("RGBA", (width - 40, 32 * 4 + 80), (0, 0, 0, 0))
    d = ImageDraw.Draw(row)
    x = 0
    for fn, lab in [
        ("blank_runestone_example.png", "official blank"),
        ("runestone_example_1.png", "official gold"),
        ("runestone_example_2.png", "official etched"),
        ("runestone_example_3.png", "official pale"),
    ]:
        im = up(Image.open(ex / fn).convert("RGBA"), 4)
        row.alpha_composite(im, (x, 0))
        d.text((x, 32 * 4 + 4), lab, font=font(10), fill=MUTED)
        x += 32 * 4 + 16
    # glyph strip
    glyphs = up(Image.open(VIEW / "alch-symbols-x4.png").convert("RGBA"), 1)
    # already 4x, maybe crop height
    if glyphs.width > width - 40:
        glyphs = glyphs.crop((0, 0, width - 40, glyphs.height))
    row.alpha_composite(glyphs, (0, 32 * 4 + 24))
    sections.append(pack_section(
        "2. Idylwild's Alchemical Codex  —  75 symbols x 3 styles (white / bordered / gold)",
        "CC0. 16x16, designed to overlay on Arcanum blanks. 225 icons + official 32x32 composites. https://opengameart.org/content/idylwilds-alchemical-codex",
        row,
        "Best symbol set for the kit. Semantic marks (star, sun, mars, arrow) stay readable on a 32px stone. Gold style matches official examples.",
        GOOD,
    ))

    # --- 3 Runic Codex ---
    sheet = Image.open(UNP / "idylwilds_runic_codex" / "runic_codex.png").convert("RGBA")
    # the sheet is 448x384 with black runes invisible on black; show white+gold portion
    # rows: inspect - earlier view had empty top. Crop lower 2/3
    # 224 unique * 3 styles, 16px. Sheet 448/16=28 cols, 384/16=24 rows.
    # Show a 4x crop of the lower part (white and gold)
    cropped = sheet.crop((0, 128, 448, 384))
    body = up(cropped, 3)  # 1344 x 768 — too tall. Use 2x and crop first 8 rows of visible
    # Take rows that have content: from y=128
    visible = up(sheet.crop((0, 128, 448, 128 + 16 * 8)), 3)  # 8 rows at 2? 3x = 1344x384
    if visible.width > width - 40:
        visible = visible.crop((0, 0, width - 40, visible.height))
    # also examples
    # Official examples are 64x64 already; show at 2x so they don't dwarf the glyph sheet.
    examples = []
    for fn, lab in [
        ("rune_example.png", "ex 1"),
        ("rune_example2.png", "ex 2"),
        ("rune_example3.png", "ex 3"),
        ("rune_example4.png", "ex 4"),
    ]:
        im = Image.open(UNP / "idylwilds_runic_codex" / fn).convert("RGBA")
        scale = 4 if im.width <= 16 else (2 if im.width <= 64 else 1)
        examples.append((up(im, scale), lab))
    ex_h = max(im.height for im, _ in examples) + 18
    exrow = Image.new("RGBA", (width - 40, ex_h + visible.height + 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(exrow)
    x = 0
    for im, lab in examples:
        exrow.alpha_composite(im, (x, 0))
        d.text((x, im.height + 2), lab, font=font(10), fill=MUTED)
        x += im.width + 12
    exrow.alpha_composite(visible, (0, ex_h))
    sections.append(pack_section(
        "3. Idylwild's Runic Codex  —  224 glyphs x 3 styles (black / white-border / gold)",
        "CC0 (OGA; itch says credit optional). 16x16, 672 icons, stone-etched and ornate. https://opengameart.org/content/idylwilds-runic-codex",
        exrow,
        "Huge glyph pool for 8+ sets. More 'Summoners War rune' than the alchemical marks, but less self-explanatory (no sword/heart). Use if we want a pure rune look.",
        GOOD,
    ))

    # --- 4 CALWeb ---
    # official previews
    shots = []
    for fn, mw, mh in [
        ("calweb-cover.png", 420, 320),
        ("calweb-shot2.png", 520, 360),  # rune tiles
        ("calweb-shot1.png", 420, 280),  # background tiles
    ]:
        im = Image.open(PREV / fn).convert("RGBA")
        shots.append(thumb(im, mw, mh, nearest=False))
    h = max(s.height for s in shots)
    row = Image.new("RGBA", (width - 40, h), (0, 0, 0, 0))
    x = 0
    for s in shots:
        row.alpha_composite(s, (x, (h - s.height) // 2))
        x += s.width + 12
    sections.append(pack_section(
        "4. CALWebDevelopment Rune Pack  —  26 Norse runes + 30 tiles in 12 colours",
        "Free 16x16 is CC0 (page: Creative Commons Zero v1.0). Paid $2 adds 32 and 64 (do not use; paid license differs). 26 runes x 5 colours + alpha, mix-and-match with square stone tiles. https://calwebdevelopment.itch.io/rune-pack",
        row,
        "Closest ready-made 16x16 kit, but only one slot shape (rounded square) and a noisier, grainier stone than our icons. Official previews only — itch download needs a $0 checkout.",
        MUTED,
    ))

    # --- 5 Kenney ---
    preview = Image.open(UNP / "kenney_runepack" / "Preview.png").convert("RGBA")
    prev_t = thumb(preview, 700, 400, nearest=False)
    # plus downsample samples already made
    ds = Image.open(VIEW / "kenney-downsample-test.png").convert("RGBA")
    ds = thumb(ds, 640, 360, nearest=True)
    row = Image.new("RGBA", (width - 40, max(prev_t.height, ds.height)), (0, 0, 0, 0))
    row.alpha_composite(prev_t, (0, 0))
    row.alpha_composite(ds, (prev_t.width + 16, 0))
    sections.append(pack_section(
        "5. Kenney Rune Pack  —  36 glyphs x 3 shapes (tile / rectangle / slab) x 3 colours, outlined or not",
        "CC0 (kenney.nl + OGA; credit Kenney.nl optional). ~50–93px vector-style tiles, plus SVG. https://kenney.nl/assets/rune-pack  https://opengameart.org/content/rune-pack",
        row,
        "Only pack with ready-made slot shapes. Looks like a puzzle game, not our 16px RPG. Glyphs turn to mush at 16; barely ok at 32. Skip for in-game icons; shapes could be masks only.",
        MUTED,
    ))

    # --- 6 OCAL ---
    ocal = Image.open(VIEW / "ocal-grid-x4.png").convert("RGBA")
    if ocal.width > width - 40:
        ocal = ocal.crop((0, 0, width - 40, ocal.height))
    sections.append(pack_section(
        "6. AntumDeluge CC0 Rune Icons  —  Openclipart (OCAL) subset, 32x32",
        "CC0 collection (sources also CC0). Soft-shaded white pebbles with black Futhark, anti-aliased. https://opengameart.org/content/cc0-rune-icons",
        ocal,
        "Readable runes, but clipart shading, not pixel art. Clashes with Merchant-Shade / Arcanum. Not recommended.",
        MUTED,
    ))

    # --- 7 DCSS ---
    # Official 6x6 preview sheet (192px), skip the zip's leftover shadow tiles.
    dcss = up(Image.open(UNP / "rune-dcss_20201223" / "rune-DCSS.png").convert("RGBA"), 3)
    sections.append(pack_section(
        "7. AntumDeluge CC0 Rune Icons  —  Dungeon Crawl Stone Soup subset, 32x32",
        "CC0 (source crawl tiles: https://opengameart.org/node/12210, also CC0). Colourful unique stones, shards, tablets, orbs — not a consistent base+symbol system. https://opengameart.org/content/cc0-rune-icons",
        dcss,
        "Fun as one-off legendary skins later, not as a set system. Style is noisier and more illustrated than our UI.",
        MUTED,
    ))

    # --- 8 Zandylion (no sheet) ---
    card = Image.new("RGBA", (width - 40, 80), (22, 20, 28, 255))
    d = ImageDraw.Draw(card)
    text(d, (12, 12), "24 engraved Futhark stones, 16x16, one grey pebble shape, 5-colour stone palette.", 12, LABEL)
    text(d, (12, 32), "Already a finished stone+glyph. Recolour would give rarity; slot shapes would still need a script.", 12, MUTED)
    text(d, (12, 52), "The actual spritesheet is the itch download (128x48). This environment could not fetch it without an itch login.", 12, MUTED)
    sections.append(pack_section(
        "8. Zandylion  —  24 Futhark Runes 16x16",
        "CC0 (page links CC0 1.0; author asks no credit and not to resell the unedited sheet). https://zandylion.itch.io/futhark",
        card,
        "Strong 16px ready-made option if we grab the sheet. Limited to 24 glyphs and one shape. Worth importing later; not required if we take the Idylwild kit.",
        MUTED,
    ))

    # --- 9 ZK symbols ---
    zk = thumb(Image.open(PREV / "zk-tiny-rpg-icons.png").convert("RGBA"), 560, 420, nearest=False)
    row = Image.new("RGBA", (width - 40, zk.height), (0, 0, 0, 0))
    row.alpha_composite(zk, (0, 0))
    sections.append(pack_section(
        "9. ZK Robotics Tiny RPG Icons  —  symbol source only (heart, sword, shield, gem)",
        "CC0, credit appreciated. 16 icons at 16x16 (and 64x64). Page discloses AI-assisted graphics. https://zkrobotics.itch.io/tiny-rpg-icons-16x16-free-cc0",
        row,
        "Useful if we want plain stat icons instead of glyphs. Style is rounder and toy-like; not a great match. Prefer Alchemical marks, or tiny hand-pixel badges in our palette.",
        MUTED,
    ))

    # skipped
    skip = Image.new("RGBA", (width - 40, 90), (0, 0, 0, 0))
    d = ImageDraw.Draw(skip)
    lines = [
        "Skipped (license): chunkcraft Arcane Arsenal (12 rune stones, 16x16) — custom, no redistribute. ByteWright Spell Circles — custom, no redistribute.",
        "CraftPix freebies — custom royalty-free, not CC0/CC-BY. 7Soul current packs — CC-BY-ND.",
        "game-icons.net — mostly CC-BY 3.0 (credit Lorc / Delapouite + game-icons.net). Vector, not pixel; only use if we accept a credit line. Not needed here.",
    ]
    for i, line in enumerate(lines):
        text(d, (0, 4 + i * 18), line, 11, MUTED)
    sections.append(pack_section(
        "Skipped / flagged",
        "Custom or ND licenses, or CC-BY vectors we do not need.",
        skip,
        "Stay with the Idylwild CC0 kit.",
        MUTED,
    ))

    total_h = sum(s.height for s in sections)
    canvas = Image.new("RGBA", (width, total_h + 16), BG)
    y = 0
    for s in sections:
        canvas.alpha_composite(s, (0, y))
        y += s.height
    canvas.save(OUT / "contact-packs.png")
    print("wrote", OUT / "contact-packs.png", canvas.size)
    return canvas


if __name__ == "__main__":
    VIEW.mkdir(parents=True, exist_ok=True)
    build_contact_runes()
    build_contact_packs()
