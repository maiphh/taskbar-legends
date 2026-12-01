#!/usr/bin/env python3
"""Render docs/vfx/*.png previews and write docs/vfx-catalog.md.

Composites Foundry lit sheets onto the actual hero or enemy sprite the
effect is anchored to. Strips use nearest-neighbour 2x scaling.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
OUT = DOCS / "vfx"
BG = (16, 28, 39, 255)
FLOOR = (37, 59, 67, 255)
FLOOR_HI = (53, 82, 83, 255)
CELL_PAD = 8
GAP = 2
SCALE = 2  # nearest-neighbour doc scale
CELL_MIN = 72

HERO_ASSETS = {
    "mw2": "medieval-warrior-pack-2",
    "hu1": "huntress",
    "wiz": "wizard-pack",
    "mw1": "medieval-warrior-pack",
    "mw3": "medieval-warrior-pack-3",
    "mh1": "martial-hero",
    "hk1": "hero-knight",
    "mh2": "martial-hero-2",
    "hu2": "huntress-2",
    "ew1": "evil-wizard",
    "priest": "priest",
    "hk2": "hero-knight-2",
    "mk1": "medieval-king-pack",
    "fw": "fantasy-warrior",
    "ew2": "evil-wizard-2",
    "mk2": "medieval-king-pack-2",
    "mh3": "martial-hero-3",
    "ew3": "evil-wizard-3",
}

HERO_NAMES = {
    "mw2": "Medieval Warrior 2",
    "hu1": "Huntress 1",
    "wiz": "Wizard",
    "mw1": "Medieval Warrior 1",
    "mw3": "Medieval Warrior 3",
    "mh1": "Martial Hero 1",
    "hk1": "Hero Knight 1",
    "mh2": "Martial Hero 2",
    "hu2": "Huntress 2",
    "ew1": "Evil Wizard 1",
    "priest": "Priest",
    "hk2": "Hero Knight 2",
    "mk1": "Medieval King 1",
    "fw": "Fantasy Warrior",
    "ew2": "Evil Wizard 2",
    "mk2": "Medieval King 2",
    "mh3": "Martial Hero 3",
    "ew3": "Evil Wizard 3",
}

SKILL_USERS = {
    "guardian-strike": ["mw2", "hk2", "mk2"],
    "guardian-shield": ["mw2"],
    "bruiser-strike": ["hk1", "fw"],
    "bruiser-heal": ["hk1"],
    "melee-cleave-strike": ["mw1"],
    "cleave": ["mw1"],
    "ranger-shot": ["hu1"],
    "ranged-burst": ["hu1"],
    "priest-heal-or-bolt": ["priest"],
    "priest-burst-heal": ["priest"],
    "hex-bolt": ["ew1", "ew3"],
    "weaken": ["ew1"],
    "banner-bolt": ["mk1"],
    "banner-buff": ["mk1"],
    "arcane-bolt": ["wiz", "ew2"],
    "fireball": ["wiz"],
    "wide-cleave-strike": ["mw3"],
    "wide-cleave": ["mw3"],
    "duelist-strike": ["mh1", "mh2", "mh3"],
    "focused-burst": ["mh1"],
    "quick-burst": ["mh2"],
    "long-range-shot": ["hu2"],
    "long-range-burst": ["hu2"],
    "wide-guardian-shield": ["hk2"],
    "bruiser-burst-heal": ["fw"],
    "wide-fireball": ["ew2"],
    "heavy-guardian-shield": ["mk2"],
    "heavy-single-burst": ["mh3"],
    "defense-break": ["ew3"],
}

# subject for the VFX (the unit it is anchored to), plus optional caster inset
# kind: 'hero-skill' | 'enemy-special' | 'status'
# subject: pack key ('mw2' or 'goblin' / 'mushroom' / 'boss_ch1' / 'boss_ch2')
# facing: 'right' for heroes, 'left' for enemies
# anim: 'idle' | 'attack' | 'hit'


def pack_dir(key: str) -> Path:
    if key in HERO_ASSETS:
        return ROOT / "public/assets/heroes" / HERO_ASSETS[key]
    if key.startswith("boss_"):
        # resolved by caller
        raise KeyError(key)
    return ROOT / "public/assets/enemies" / key


class Atlas:
    def __init__(self, folder: Path, zoom: float = 1.0):
        self.folder = folder
        self.zoom = zoom
        self.data = json.loads((folder / "atlas.json").read_text())
        self.sheet = Image.open(folder / "sprites.png").convert("RGBA")

    def frame(self, animation: str, index: int = 0) -> dict:
        anim = self.data["animations"][animation]
        frames = anim["frames"]
        fi = frames[min(index, len(frames) - 1)]
        return self.data["frames"][fi]

    def extract(self, animation: str, index: int, flip: bool) -> tuple[Image.Image, tuple[int, int], int]:
        """Return cropped sprite, (anchor_x, anchor_y) in crop space, body height."""
        fr = self.frame(animation, index)
        x, y, w, h = fr["x"], fr["y"], fr["w"], fr["h"]
        tile = self.sheet.crop((x, y, x + w, y + h))
        cb = fr.get("contentBounds") or [0, 0, w - 1, h - 1]
        pad = 2
        l = max(0, cb[0] - pad)
        t = max(0, cb[1] - pad)
        r = min(w, cb[2] + 1 + pad)
        b = min(h, cb[3] + 1 + pad)
        crop = tile.crop((l, t, r, b))
        ax = fr["anchor"]["x"] - l
        ay = fr["anchor"]["y"] - t
        if flip:
            crop = crop.transpose(Image.FLIP_LEFT_RIGHT)
            ax = crop.size[0] - 1 - ax
        if self.zoom != 1:
            nw = max(1, round(crop.size[0] * self.zoom))
            nh = max(1, round(crop.size[1] * self.zoom))
            crop = crop.resize((nw, nh), Image.Resampling.NEAREST)
            ax = round(ax * self.zoom)
            ay = round(ay * self.zoom)
        height = max(1, ay - 0)  # approx body from top? better: content height
        body = max(1, round((cb[3] - cb[1] + 1) * self.zoom))
        return crop, (ax, ay), body


class VfxSheet:
    def __init__(self, key: str):
        folder = ROOT / "public/assets/vfx" / key
        self.key = key
        self.data = json.loads((folder / "atlas.json").read_text())
        self.sheet = Image.open(folder / "sprites.png").convert("RGBA")
        self.cell = tuple(self.data["cellSize"])
        self.anchor = self.data["anchor"]
        self.frames = self.data["frames"]
        self.loop = bool(self.data.get("loop"))
        self.blend = self.data.get("blend", "lighter")
        self.source_id = self.data.get("meta", {}).get("sourceId", key)

    def extract(self, index: int, scale: float) -> tuple[Image.Image, tuple[int, int]]:
        fr = self.frames[index]
        tile = self.sheet.crop((fr["x"], fr["y"], fr["x"] + fr["w"], fr["y"] + fr["h"]))
        ax, ay = self.anchor["x"], self.anchor["y"]
        if scale != 1:
            nw = max(1, round(tile.size[0] * scale))
            nh = max(1, round(tile.size[1] * scale))
            tile = tile.resize((nw, nh), Image.Resampling.NEAREST)
            ax = round(ax * scale)
            ay = round(ay * scale)
        return tile, (ax, ay)


def blit(dst: Image.Image, src: Image.Image, xy: tuple[int, int], mode: str) -> None:
    x, y = xy
    sw, sh = src.size
    dw, dh = dst.size
    if x >= dw or y >= dh or x + sw <= 0 or y + sh <= 0:
        return
    src_box = (max(0, -x), max(0, -y), min(sw, dw - x), min(sh, dh - y))
    dst_xy = (max(0, x), max(0, y))
    piece = src.crop(src_box)
    if mode == "source-over":
        dst.alpha_composite(piece, dest=dst_xy)
        return
    # additive / lighter for bright hits
    layer = Image.new("RGBA", dst.size, (0, 0, 0, 0))
    layer.paste(piece, dst_xy)
    # scale RGB by alpha, add to dest, keep dest alpha coverage
    dst_rgb = dst.convert("RGB")
    lay_rgb = layer.convert("RGB")
    # only add where layer has alpha
    added = ImageChops.add(dst_rgb, lay_rgb, scale=1.35, offset=0)
    out = added.convert("RGBA")
    # restore original alpha as base, then cover with src alpha
    base_a = dst.split()[3]
    src_a = layer.split()[3]
    out.putalpha(ImageChops.lighter(base_a, src_a))
    dst.paste(out, (0, 0))


def frame_area(sheet: "VfxSheet", index: int) -> int:
    fr = sheet.frames[index]
    cb = fr.get("contentBounds")
    if not cb:
        return 0
    return max(0, (cb[2] - cb[0] + 1) * (cb[3] - cb[1] + 1))


def key_frames(sheet: "VfxSheet", impact: int | None, loop: bool) -> list[int]:
    count = len(sheet.frames)
    if count <= 1:
        return [0]
    nonempty = [i for i in range(count) if frame_area(sheet, i) > 0] or list(range(count))
    if loop or impact is None:
        picks = [nonempty[round(i * (len(nonempty) - 1) / 3)] for i in range(4)]
        return list(dict.fromkeys(picks))
    impact = max(0, min(count - 1, impact))
    peak = max(nonempty, key=lambda i: frame_area(sheet, i))
    pre = [i for i in nonempty if i < impact]
    mid = pre[len(pre) // 2] if pre else nonempty[0]
    # prefer a visually strong mid if the half-way frame is tiny
    if pre and frame_area(sheet, mid) < frame_area(sheet, peak) * 0.35 and peak not in (0, impact):
        mid = peak if peak < impact else mid
    post_cands = [i for i in nonempty if i > impact]
    post = post_cands[len(post_cands) // 2] if post_cands else None
    picks = [nonempty[0], mid, impact]
    if post is not None:
        picks.append(post)
    elif peak not in picks:
        picks.append(peak)
    out = []
    for p in picks:
        if p not in out:
            out.append(p)
    if peak not in out and peak < impact:
        # insert peak before impact
        out.insert(-1 if impact in out else len(out), peak)
        if len(out) > 4:
            # drop a redundant mid
            out = [out[0], peak, impact] + ([out[-1]] if out[-1] not in (out[0], peak, impact) else [])
    return out[:4]



def attach_origin_y(slot: str, say: int, body: int, vfx: "VfxSheet", scale: float, offset_y: float = 0) -> float:
    """Match src/core/vfx.ts vfxAttachOrigin: chest, feet, or above the visible head."""
    if slot == "feet":
        return say + offset_y
    if slot == "chest":
        return say - body * 0.45 + offset_y
    visible_top = say - body
    below_pivot = (vfx.cell[1] - vfx.anchor["y"]) * scale
    return visible_top - 2 - below_pivot + offset_y

def compose_strip(
    subject: Atlas,
    subject_anim: str,
    subject_flip: bool,
    vfx: VfxSheet,
    vfx_scale: float,
    frames: list[int],
    slot: str,
    highlight: int | None,
    offset_x: float = 0,
    offset_y: float = 0,
) -> Image.Image:
    sprite, (sax, say), body = subject.extract(subject_anim, 0, subject_flip)
    # Cap oversized overlays so the unit stays visible in the catalog.
    max_h = max(body * 1.8, vfx.cell[1])
    preview_scale = vfx_scale
    if vfx.cell[1] * preview_scale > max_h:
        preview_scale = max_h / vfx.cell[1]
    vfx_imgs = [vfx.extract(i, preview_scale) for i in frames]
    vfx_scale = preview_scale

    # layout in unscaled space, then 2x
    # origin: baseline at say, x at sax
    def extents(vimg, vax, vay):
        # sprite at (0,0) with anchor (sax,say). vfx origin depends on anchor.
        origin_y = attach_origin_y(slot, say, body, vfx, vfx_scale, offset_y)
        # vfx top-left relative to sprite top-left
        vx = sax - vax + offset_x
        vy = origin_y - vay
        minx = min(0, vx)
        miny = min(0, vy)
        maxx = max(sprite.size[0], vx + vimg.size[0])
        maxy = max(sprite.size[1], vy + vimg.size[1])
        return minx, miny, maxx, maxy, vx, vy

    mins = []
    for (vimg, (vax, vay)), fi in zip(vfx_imgs, frames):
        mins.append(extents(vimg, vax, vay))
    minx = min(m[0] for m in mins) - CELL_PAD
    miny = min(m[1] for m in mins) - CELL_PAD
    maxx = max(m[2] for m in mins) + CELL_PAD
    maxy = max(m[3] for m in mins) + CELL_PAD
    cw = int(round(max(CELL_MIN, maxx - minx)))
    ch = int(round(max(CELL_MIN, maxy - miny)))

    cells = []
    for (vimg, (vax, vay)), fi, ext in zip(vfx_imgs, frames, mins):
        cell = Image.new("RGBA", (cw, ch), BG)
        draw = ImageDraw.Draw(cell)
        # floor at sprite baseline
        base_y = int(round(say - miny))
        draw.rectangle([0, base_y, cw, ch], fill=FLOOR)
        draw.line([0, base_y, cw, base_y], fill=FLOOR_HI)
        # sprite
        sx = int(round(-minx))
        sy = int(round(-miny))
        cell.alpha_composite(sprite, (sx, sy))
        # vfx
        origin_y = attach_origin_y(slot, say, body, vfx, vfx_scale, offset_y)
        vx = int(round(sax - vax + offset_x - minx))
        vy = int(round(origin_y - vay - miny))
        blit(cell, vimg, (vx, vy), vfx.blend)
        if highlight is not None and fi == highlight:
            # 1px gold frame to mark the impact cell
            gold = (240, 207, 127, 220)
            draw = ImageDraw.Draw(cell)
            draw.rectangle([0, 0, cw - 1, ch - 1], outline=gold)
        cells.append(cell)

    strip_w = len(cells) * cw + (len(cells) - 1) * GAP
    strip = Image.new("RGBA", (strip_w, ch), BG)
    x = 0
    for cell in cells:
        strip.alpha_composite(cell, (x, 0))
        x += cw + GAP
    if SCALE != 1:
        strip = strip.resize((strip.size[0] * SCALE, strip.size[1] * SCALE), Image.Resampling.NEAREST)
    return strip.convert("RGB")


def quantize(path: Path) -> None:
    tmp = path.with_suffix(".q.png")
    result = subprocess.run(
        ["pngquant", "--force", "--quality=60-90", "--speed", "1", "--output", str(tmp), str(path)],
        capture_output=True,
        text=True,
    )
    if result.returncode == 0 and tmp.exists():
        tmp.replace(path)
    else:
        # fallback: pillow adaptive palette
        im = Image.open(path).convert("RGB")
        im = im.quantize(colors=64, method=Image.Quantize.MEDIANCUT)
        im.save(path, optimize=True)
        if tmp.exists():
            tmp.unlink()


def hero_atlas(hero_id: str) -> Atlas:
    return Atlas(ROOT / "public/assets/heroes" / HERO_ASSETS[hero_id])


def enemy_atlas(kind: str, zoom: float = 1.0) -> Atlas:
    if kind == "boss_ch1":
        return Atlas(ROOT / "public/assets/heroes/fantasy-warrior", zoom=zoom)
    if kind == "boss_ch2":
        return Atlas(ROOT / "public/assets/heroes/evil-wizard-2", zoom=zoom)
    return Atlas(ROOT / "public/assets/enemies" / kind, zoom=zoom)


def names(ids: list[str]) -> str:
    return ", ".join(f"{HERO_NAMES[i]} (`{i}`)" for i in ids)


def load_vfx_config() -> dict:
    design = json.loads((ROOT / "src/design-config.json").read_text())
    catalog = json.loads((ROOT / "public/assets/vfx/catalog.json").read_text())
    sheets = {s["key"]: s for s in catalog["sheets"]}
    return design["vfx"], sheets


# ---------- catalog entries ----------

def entries() -> list[dict]:
    vfx, _sheets = load_vfx_config()
    skills = vfx["skills"]
    statuses = vfx["statuses"]

    def skill(id: str, *, title: str, group: str, binding: dict | None = None,
              users: str, subject: str, subject_kind: str, anim: str,
              notes: str = "", flagged: bool = False, image_id: str | None = None,
              used_by_extra: str | None = None):
        raw = binding if binding is not None else skills[id]
        sheet = raw["sheet"]
        vs = VfxSheet(sheet)
        return {
            "id": id,
            "image_id": image_id or id,
            "title": title,
            "group": group,
            "foundry": vs.source_id,
            "sheet": sheet,
            "anchor": raw.get("anchor", "target"),
            "slot": raw.get("slot", "chest"),
            "offsetX": raw.get("offsetX", 0),
            "offsetY": raw.get("offsetY", 0),
            "scale": raw.get("scale", 1),
            "loop": bool(raw.get("loop")),
            "impactFrame": raw.get("impactFrame"),
            "blend": vs.blend,
            "frames": len(vs.frames),
            "users": users,
            "used_by_extra": used_by_extra,
            "subject": subject,
            "subject_kind": subject_kind,
            "anim": anim,
            "notes": notes,
            "flagged": flagged,
            "binding": raw,
        }

    out: list[dict] = []

    # Hero basics
    out.append(skill("guardian-strike", title="guardian-strike", group="hero-basic",
                     users=names(SKILL_USERS["guardian-strike"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Melee basic for the guardian family."))
    out.append(skill("bruiser-strike", title="bruiser-strike", group="hero-basic",
                     users=names(SKILL_USERS["bruiser-strike"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    out.append(skill("melee-cleave-strike", title="melee-cleave-strike", group="hero-basic",
                     users=names(SKILL_USERS["melee-cleave-strike"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    out.append(skill("wide-cleave-strike", title="wide-cleave-strike", group="hero-basic",
                     users=names(SKILL_USERS["wide-cleave-strike"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    out.append(skill("duelist-strike", title="duelist-strike", group="hero-basic",
                     users=names(SKILL_USERS["duelist-strike"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    out.append(skill("ranger-shot", title="ranger-shot", group="hero-basic",
                     users=names(SKILL_USERS["ranger-shot"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    out.append(skill("long-range-shot", title="long-range-shot", group="hero-basic",
                     users=names(SKILL_USERS["long-range-shot"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    # priest has two playbacks
    bolt = dict(skills["priest-heal-or-bolt"])
    bolt.pop("heal", None)
    out.append(skill("priest-heal-or-bolt", title="priest-heal-or-bolt (bolt)", group="hero-basic",
                     binding=bolt, image_id="priest-heal-or-bolt-bolt",
                     users=names(SKILL_USERS["priest-heal-or-bolt"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Used when the priest falls back to a damage bolt because no ally needs a heal."))
    out.append(skill("priest-heal-or-bolt", title="priest-heal-or-bolt (heal)", group="hero-basic",
                     binding=skills["priest-heal-or-bolt"]["heal"],
                     image_id="priest-heal-or-bolt-heal",
                     users=names(SKILL_USERS["priest-heal-or-bolt"]),
                     subject="mw2", subject_kind="hero", anim="idle",
                     notes="Used when the basic heals a hurt ally. Anchored on the healed unit."))
    out.append(skill("hex-bolt", title="hex-bolt", group="hero-basic",
                     users=names(SKILL_USERS["hex-bolt"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    out.append(skill("banner-bolt", title="banner-bolt", group="hero-basic",
                     users=names(SKILL_USERS["banner-bolt"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    out.append(skill("arcane-bolt", title="arcane-bolt", group="hero-basic",
                     users=names(SKILL_USERS["arcane-bolt"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))

    # Hero actives
    out.append(skill("guardian-shield", title="guardian-shield", group="hero-active",
                     users=names(SKILL_USERS["guardian-shield"]),
                     subject="mw2", subject_kind="hero", anim="idle",
                     notes="Oneshot on the caster; the shield status then loops `holy/shield-bubble` for the logic duration."))
    out.append(skill("wide-guardian-shield", title="wide-guardian-shield", group="hero-active",
                     users=names(SKILL_USERS["wide-guardian-shield"]),
                     subject="hk2", subject_kind="hero", anim="idle",
                     notes="Same sheet as guardian-shield, shown on Hero Knight 2."))
    out.append(skill("heavy-guardian-shield", title="heavy-guardian-shield", group="hero-active",
                     users=names(SKILL_USERS["heavy-guardian-shield"]),
                     subject="mk2", subject_kind="hero", anim="idle",
                     notes="Same sheet as guardian-shield, drawn at scale 1.25 on Medieval King 2."))
    out.append(skill("bruiser-heal", title="bruiser-heal", group="hero-active",
                     users=names(SKILL_USERS["bruiser-heal"]),
                     subject="hk1", subject_kind="hero", anim="idle",
                     notes="Self-heal oneshot. A following HoT uses the `hot` regen-aura."))
    out.append(skill("bruiser-burst-heal", title="bruiser-burst-heal", group="hero-active",
                     users=names(SKILL_USERS["bruiser-burst-heal"]),
                     subject="fw", subject_kind="hero", anim="idle",
                     notes="Self-sustain heal oneshot on Fantasy Warrior."))
    out.append(skill("cleave", title="cleave", group="hero-active",
                     users=names(SKILL_USERS["cleave"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Primary DoT is the looping `dot` / poisoned aura."))
    out.append(skill("wide-cleave", title="wide-cleave", group="hero-active",
                     users=names(SKILL_USERS["wide-cleave"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Stun on the target then uses the `stun` / stun-stars aura."))
    out.append(skill("ranged-burst", title="ranged-burst", group="hero-active",
                     users=names(SKILL_USERS["ranged-burst"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="spdDown on the target then uses the `slowed` aura."))
    out.append(skill("long-range-burst", title="long-range-burst", group="hero-active",
                     users=names(SKILL_USERS["long-range-burst"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Same sheet as ranged-burst, used by Huntress 2. spdDown uses `slowed`."))
    out.append(skill("priest-burst-heal", title="priest-burst-heal", group="hero-active",
                     users=names(SKILL_USERS["priest-burst-heal"]),
                     subject="mw2", subject_kind="hero", anim="idle",
                     notes="Anchored on the healed ally. dmgReduction then uses the `blessed` aura."))
    out.append(skill("weaken", title="weaken", group="hero-active",
                     users=names(SKILL_USERS["weaken"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Applies atkDown / defDown, shown as colour-coded down-arrows above the target’s head."))
    out.append(skill("defense-break", title="defense-break", group="hero-active",
                     users=names(SKILL_USERS["defense-break"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Applies atkDown / defDown, shown as colour-coded down-arrows above the target’s head."))
    out.append(skill("banner-buff", title="banner-buff", group="hero-active",
                     users=names(SKILL_USERS["banner-buff"]),
                     subject="mw2", subject_kind="hero", anim="idle",
                     notes="Oneshot on the buffed ally. atkUp then loops `power-up-aura`."))
    out.append(skill("fireball", title="fireball", group="hero-active",
                     users=names(SKILL_USERS["fireball"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    out.append(skill("wide-fireball", title="wide-fireball", group="hero-active",
                     users=names(SKILL_USERS["wide-fireball"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Same sheet as fireball, used by Evil Wizard 2."))
    out.append(skill("focused-burst", title="focused-burst", group="hero-active",
                     users=names(SKILL_USERS["focused-burst"]),
                     subject="goblin", subject_kind="enemy", anim="hit"))
    out.append(skill("quick-burst", title="quick-burst", group="hero-active",
                     users=names(SKILL_USERS["quick-burst"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Same sheet as focused-burst, used by Martial Hero 2."))
    out.append(skill("heavy-single-burst", title="heavy-single-burst", group="hero-active",
                     users=names(SKILL_USERS["heavy-single-burst"]),
                     subject="goblin", subject_kind="enemy", anim="hit",
                     notes="Same sheet as focused-burst, used by Martial Hero 3."))

    # Enemy specials
    out.append(skill("assassin-leap", title="assassin-leap", group="enemy-special",
                     users="Assassin (grunt / goblin visual)",
                     subject="mw2", subject_kind="hero", anim="hit",
                     notes="Optional enemy special. The leap lands this slash on the marked hero."))
    out.append(skill("bomber-blast", title="bomber-blast", group="enemy-special",
                     users="Bomber (brute / mushroom visual)",
                     subject="mw2", subject_kind="hero", anim="hit",
                     notes="Optional area special, shown on a hero in the blast."))
    out.append(skill("boss-ch1-cleave", title="boss-ch1-cleave", group="enemy-special",
                     users="Gorm, the Ashen Brute (`boss_ch1`)",
                     subject="mw2", subject_kind="hero", anim="hit",
                     notes="Optional boss special. defDown on hit uses the steel-blue down-arrow (display: crushed)."))
    out.append(skill("boss-ch2-cleave", title="boss-ch2-cleave", group="enemy-special",
                     users="Nyx, the Hex Sovereign (`boss_ch2`)",
                     subject="mw2", subject_kind="hero", anim="hit",
                     notes="Same sheet as Gorm's cleave, used by the chapter 2 boss."))
    out.append(skill("boss-ch1-enrage", title="boss-ch1-enrage", group="enemy-special",
                     users="Gorm, the Ashen Brute (`boss_ch1`)",
                     subject="mw2", subject_kind="hero", anim="hit",
                     notes="Optional enrage burst, shown on a hero in the burst."))
    out.append(skill("boss-ch2-enrage", title="boss-ch2-enrage", group="enemy-special",
                     users="Nyx, the Hex Sovereign (`boss_ch2`)",
                     subject="mw2", subject_kind="hero", anim="hit",
                     notes="Same sheet as Gorm's enrage, used by the chapter 2 boss."))

    # Statuses
    def status(id: str, *, title: str, subject: str, subject_kind: str, users: str,
               notes: str = "", flagged: bool = False, catalog_only: bool = False,
               anim: str = "idle"):
        raw = statuses[id]
        sheet = raw["sheet"]
        vs = VfxSheet(sheet)
        note = notes
        if catalog_only:
            extra = "Catalog-only: defined in the status catalog, not applied by a current config skill. Reuses an imported sheet."
            note = f"{note} {extra}".strip()
        return {
            "id": id,
            "image_id": f"status-{id}",
            "title": title,
            "group": "status",
            "foundry": vs.source_id,
            "sheet": sheet,
            "anchor": raw.get("anchor", "caster"),
            "slot": raw.get("slot", "feet"),
            "offsetX": raw.get("offsetX", 0),
            "offsetY": raw.get("offsetY", 0),
            "scale": raw.get("scale", 1),
            "loop": True,
            "impactFrame": raw.get("impactFrame"),
            "blend": vs.blend,
            "frames": len(vs.frames),
            "users": users,
            "used_by_extra": None,
            "subject": subject,
            "subject_kind": subject_kind,
            "anim": anim,
            "notes": note,
            "flagged": flagged,
            "binding": raw,
            "catalog_only": catalog_only,
        }

    out.append(status("shield", title="shield", subject="mw2", subject_kind="hero",
                      users="Applied by guardian shields (mw2, hk2, mk2) and some passives.",
                      notes="Loops for the shield's logic duration and stops on expiry."))
    out.append(status("atkUp", title="atkUp", subject="mw2", subject_kind="hero",
                      users="Applied by banner-buff (mk1) and similar ally attack buffs.",
                      notes="Loops on the buffed unit."))
    out.append(status("dmgReduction", title="dmgReduction", subject="mw2", subject_kind="hero",
                      users="Applied by priest-burst-heal and similar mitigation.",
                      notes="Loops on the protected unit."))
    out.append(status("hot", title="hot", subject="hk1", subject_kind="hero",
                      users="Applied by bruiser-heal (hk1) as a follow-up heal-over-time.",
                      notes="Loops for the HoT duration."))
    out.append(status("steadfast", title="steadfast", subject="mw2", subject_kind="hero",
                      users="Stun-end grant / control follow-up on heroes.",
                      notes="Reuses the blessed loop."))
    out.append(status("spdDown", title="spdDown", subject="goblin", subject_kind="enemy",
                      users="Applied by ranged-burst and long-range-burst (hu1, hu2).",
                      notes="Loops on the slowed unit."))
    out.append(status("dot", title="dot", subject="goblin", subject_kind="enemy",
                      users="Applied by cleave (mw1) as a generic DoT.",
                      notes="Loops while the DoT stacks last."))
    out.append(status("stun", title="stun", subject="goblin", subject_kind="enemy",
                      users="Applied by wide-cleave (mw3).",
                      notes="Head-anchored loop; stops when the stun expires or is cleansed.",
                      anim="idle"))
    out.append(status("atkDown", title="atkDown", subject="goblin", subject_kind="enemy",
                      users="Applied by weaken (ew1), defense-break (ew3), and similar.",
                      notes=(
                          "Small looping down-arrow above the head, recolored red/orange from Foundry `ui/debuff-arrow` "
                          "so it does not cover the sprite. Offset slightly left of centre so it sits beside defDown when both apply."
                      )))
    out.append(status("defDown", title="defDown", subject="goblin", subject_kind="enemy",
                      users="Applied by weaken (ew1), defense-break (ew3), and Gorm's crush (boss-ch1-cleave).",
                      notes=(
                          "Small looping down-arrow above the head, recolored steel-blue/grey from Foundry `ui/debuff-arrow`, offset slightly right of centre. "
                          "Boss crush uses the display name “crushed”."
                      )))
    out.append(status("spdUp", title="spdUp", subject="mw2", subject_kind="hero",
                      users="No current hero skill applies this; sheet is a reuse of `power-up-aura`.",
                      catalog_only=True))
    out.append(status("sleep", title="sleep", subject="goblin", subject_kind="enemy",
                      users="No current hero skill applies this; sheet is a reuse of `stun-stars`.",
                      catalog_only=True, anim="idle"))
    out.append(status("petrification", title="petrification", subject="goblin", subject_kind="enemy",
                      users="No current hero skill applies this; sheet is a reuse of `rock-shatter`.",
                      catalog_only=True))
    out.append(status("immunity", title="immunity", subject="mw2", subject_kind="hero",
                      users="No current hero skill applies this; sheet is a reuse of `blessed`.",
                      catalog_only=True))
    out.append(status("buffBlock", title="buffBlock", subject="goblin", subject_kind="enemy",
                      users="No current hero skill applies this; sheet is a reuse of `hex-sigil`.",
                      catalog_only=True))
    return out


def subject_atlas(entry: dict) -> tuple[Atlas, bool]:
    kind = entry["subject_kind"]
    sub = entry["subject"]
    if kind == "hero":
        return hero_atlas(sub), False  # face right
    if sub in ("boss_ch1", "boss_ch2"):
        return enemy_atlas(sub, zoom=1.0), True
    return enemy_atlas(sub), True  # face left


def render_entry(entry: dict) -> Path:
    vfx = VfxSheet(entry["sheet"])
    atlas, flip = subject_atlas(entry)
    anim = entry["anim"]
    if anim == "hit" and "hit" not in atlas.data["animations"]:
        anim = "idle"
    if anim == "attack" and "attack" not in atlas.data["animations"]:
        anim = "idle"
    loop = entry["loop"]
    impact = None if loop else entry.get("impactFrame")
    frames = key_frames(vfx, impact, loop)
    img = compose_strip(
        atlas, anim, flip, vfx, float(entry["scale"]), frames,
        entry.get("slot") or "chest", highlight=None if loop else impact,
        offset_x=float(entry.get("offsetX") or 0),
        offset_y=float(entry.get("offsetY") or 0),
    )
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{entry['image_id']}.png"
    img.save(path, optimize=True)
    quantize(path)
    return path


def playback_label(entry: dict) -> str:
    if entry["loop"]:
        impact = entry.get("impactFrame")
        extra = f"; impactFrame {impact} is unused because the aura loops at native speed" if impact is not None else ""
        return f"loop · anchor `{entry['anchor']}` · slot `{entry.get('slot', 'feet')}` · scale {entry['scale']}{extra}"
    return f"oneshot · anchor `{entry['anchor']}` · slot `{entry.get('slot', 'chest')}` · impactFrame {entry['impactFrame']} · scale {entry['scale']}"


def write_markdown(items: list[dict], image_paths: dict[str, Path]) -> None:
    lines = [
        "# Combat VFX catalog",
        "",
        "Per-use-case map of every current hero skill, optional enemy special, and buff or debuff status to a [pVFX Foundry](https://nerijs.itch.io/pvfx-foundry) 1.2.0 lit/grid sheet. This expands the coverage table in [`vfx.md`](vfx.md).",
        "",
        "Each image is a nearest-neighbour 2× strip of key frames composited on the unit the effect is anchored to. Placement uses the sprite’s visible ink bounds, not the raw frame box: hits, impacts and projectiles sit on the chest; wrap auras and ground rings sit on the feet; stun, sleep and the atk/def down icons sit above the head. The gold outline, when present, marks the configured `impactFrame`. Looping auras show four frames through the cycle instead. Game logic still applies damage, heals and statuses at the action’s existing `impactTick`; these images are documentation only.",
        "",
        "Sheets are CC0-1.0 (credit appreciated: “VFX from PVFX Foundry by Pixel VFX Studio.”). Character sprites are the game’s LuizMelo packs, also CC0. See `CREDITS.md`.",
        "",
        "`atkDown` and `defDown` use small looping down-arrows derived from Foundry `ui/debuff-arrow`, recolored so ATK is red/orange and DEF is steel-blue/grey, and placed above the head so they never cover the sprite.",
        "",
        "Passives do not have their own VFX. Catalog-only statuses (no current skill applies them) reuse an already-imported sheet rather than pulling another CC0 pack.",
        "",
        "## Contents",
        "",
        "- [Hero basics](#hero-basics)",
        "- [Hero actives](#hero-actives)",
        "- [Enemy specials](#enemy-specials)",
        "- [Status effects](#status-effects)",
        "",
    ]

    groups = [
        ("hero-basic", "Hero basics"),
        ("hero-active", "Hero actives"),
        ("enemy-special", "Enemy specials"),
        ("status", "Status effects"),
    ]
    for gid, heading in groups:
        lines.append(f"## {heading}")
        lines.append("")
        if gid == "enemy-special":
            lines.append("These optional specials reuse hero sheets already imported for the party.")
            lines.append("")
        if gid == "status":
            lines.append("Auras loop on the unit for the logic duration and stop on expiry or cleanse. Wrap auras sit on the feet; stun, sleep and the atk/def down icons sit above the head.")
            lines.append("")
        for entry in items:
            if entry["group"] != gid:
                continue
            flag = " " if not entry["flagged"] else ""
            lines.append(f"### {entry['title']}")
            lines.append("")
            if entry["flagged"]:
                lines.append("> **FLAGGED GAP:** no dedicated Foundry “stat down” loop. Fallback documented in the notes.")
                lines.append("")
            lines.append(f"- **Foundry effect:** `{entry['foundry']}` (`{entry['sheet']}`)")
            lines.append(f"- **Playback:** {playback_label(entry)}")
            who = "Used by" if entry["group"] != "status" else "Applied by / used on"
            lines.append(f"- **{who}:** {entry['users']}")
            if entry["notes"]:
                lines.append(f"- **Notes:** {entry['notes']}")
            rel = f"vfx/{entry['image_id']}.png"
            lines.append("")
            lines.append(f"![{entry['title']}]({rel})")
            lines.append("")

    (DOCS / "vfx-catalog.md").write_text("\n".join(lines) + "\n")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    # drop stale catalog pngs we own (status-* and skill ids)
    items = entries()
    wanted = {e["image_id"] for e in items}
    for old in OUT.glob("*.png"):
        if old.stem not in wanted and old.stem != "README":
            # only remove files this script would have written; leave anything else
            if old.stem.startswith("status-") or old.stem in wanted or "vfx" in old.name:
                old.unlink()
    paths = {}
    for entry in items:
        path = render_entry(entry)
        paths[entry["image_id"]] = path
        size = path.stat().st_size
        print(f"{entry['image_id']:36} {path.name:40} {size:6} bytes")
    write_markdown(items, paths)
    total = sum(p.stat().st_size for p in paths.values())
    print(f"wrote {len(paths)} images, {total} bytes, {DOCS / 'vfx-catalog.md'}")


if __name__ == "__main__":
    main()
