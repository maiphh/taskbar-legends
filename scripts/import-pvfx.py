#!/usr/bin/env python3
"""Copy selected pVFX Foundry 1.2.0 lit/grid sheets into public/assets/vfx/.

Source (not committed): /workspace/vfx-research/pvfx-foundry/unpacked/
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = Path("/workspace/vfx-research/pvfx-foundry/unpacked")
DEST = ROOT / "public/assets/vfx"

WANTED = [
    "impacts/magic-hit",
    "impacts/crit-hit",
    "impacts/rock-shatter",
    "melee/sword-combo",
    "melee/greatsword-sweep",
    "melee/spin-slash",
    "melee/hammer-smash",
    "projectiles/arrow-impact",
    "fire/fireball-impact",
    "holy/holy-heal",
    "holy/holy-nova",
    "holy/shield-bubble",
    "holy/regen-aura",
    "shadow/hex-sigil",
    "shadow/doom-mark",
    "status/stun-stars",
    "status/slowed",
    "status/poisoned",
    "status/power-up-aura",
    "status/blessed",
    "ui/buff-arrow",
    "ui/debuff-arrow",
]


def additive(eid: str, loop: bool) -> str:
    if eid.startswith(("status/poisoned", "status/slowed", "shadow/doom-mark", "ui/")):
        return "source-over"
    if loop and eid.startswith("status/") and "power-up" not in eid and "blessed" not in eid and "stun" not in eid:
        return "source-over"
    return "lighter"


def main() -> None:
    pack = json.loads((SRC / "pack.json").read_text())
    by_id = {e["id"]: e for e in pack["effects"]}
    DEST.mkdir(parents=True, exist_ok=True)
    shutil.copy(SRC / "LICENSE.txt", DEST / "PVFX-Foundry-LICENSE.txt")
    catalog = []
    for eid in WANTED:
        e = by_id[eid]
        art = e["artifacts"]["lit"]["grid"]
        man = json.loads((SRC / art["manifest"]).read_text())
        key = "pvfx-" + eid.split("/")[-1]
        out = DEST / key
        out.mkdir(parents=True, exist_ok=True)
        shutil.copy(SRC / art["sheet"], out / "sprites.png")
        w, h = e["size"]
        frames = []
        for i in range(e["frames"]):
            frames.append({
                "name": f"{key}/{i:03d}",
                "index": i,
                "x": (i % 8) * w,
                "y": (i // 8) * h,
                "w": w,
                "h": h,
                "durationMs": e["frame_ms"],
                "contentBounds": man["frames"][i].get("visible_bounds"),
            })
        blend = additive(eid, bool(e["loop"]))
        atlas = {
            "key": key,
            "image": "sprites.png",
            "imageSize": [w * min(8, e["frames"]), ((e["frames"] + 7) // 8) * h],
            "cellSize": [w, h],
            "anchor": {"x": man["pivot"][0], "y": man["pivot"][1]},
            "loop": bool(e["loop"]),
            "blend": blend,
            "frames": frames,
            "durationMs": e["frames"] * e["frame_ms"],
            "meta": {
                "sourcePack": "pvfx-foundry",
                "sourceId": eid,
                "source": f"PVFX Foundry 1.2.0 lit/grid {eid}",
                "licence": "CC0-1.0",
                "tier": "lit",
                "nativeFrameMs": e["frame_ms"],
                "pivot": man["pivot"],
            },
        }
        (out / "atlas.json").write_text(json.dumps(atlas, indent=2) + "\n")
        catalog.append({
            "key": key,
            "sourceId": eid,
            "frames": e["frames"],
            "frameMs": e["frame_ms"],
            "loop": bool(e["loop"]),
            "size": [w, h],
            "pivot": man["pivot"],
            "blend": blend,
        })
        print(key)
    derive_stat_down_arrows(catalog)
    (DEST / "catalog.json").write_text(json.dumps({
        "pack": "pvfx-foundry",
        "version": "1.2.0",
        "tier": "lit",
        "licence": "CC0-1.0",
        "sheets": catalog,
    }, indent=2) + "\n")


def derive_stat_down_arrows(catalog: list) -> None:
    """Looping, colour-coded down-arrows from Foundry ui/debuff-arrow.

    atkDown is red/orange; defDown is steel blue/grey. Cropped so the icon
    sits above the head without covering the sprite.
    """
    import colorsys
    try:
        from PIL import Image
    except ImportError as exc:
        raise SystemExit('Pillow is required to derive atk/def down arrows') from exc

    src_dir = DEST / 'pvfx-debuff-arrow'
    src_atlas = json.loads((src_dir / 'atlas.json').read_text())
    sheet = Image.open(src_dir / 'sprites.png').convert('RGBA')
    src_frames = [3, 4, 5, 6, 7, 6, 5, 4]
    tiles = []
    union = None
    for i in src_frames:
        fr = src_atlas['frames'][i]
        tile = sheet.crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h']))
        tiles.append(tile)
        bb = tile.split()[-1].getbbox()
        if not bb:
            continue
        if union is None:
            union = list(bb)
        else:
            union[0] = min(union[0], bb[0]); union[1] = min(union[1], bb[1])
            union[2] = max(union[2], bb[2]); union[3] = max(union[3], bb[3])
    if union is None:
        raise SystemExit('debuff-arrow frames were empty')
    pad = 2
    left, top = max(0, union[0] - pad), max(0, union[1] - pad)
    right = min(tiles[0].size[0], union[2] + pad)
    bottom = min(tiles[0].size[1], union[3] + pad)
    cw, ch = right - left, bottom - top

    def recolor(tile: Image.Image, kind: str) -> Image.Image:
        out = tile.copy()
        px = out.load()
        for y in range(out.height):
            for x in range(out.width):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                _h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
                if kind == 'atk':
                    h, s, v = 0.045, min(1.0, s * 1.15 + 0.08), min(1.0, v * 1.08)
                else:
                    h, s, v = 0.58, min(1.0, s * 0.45 + 0.12), min(1.0, v * 0.98)
                rr, gg, bb = colorsys.hsv_to_rgb(h, s, v)
                px[x, y] = (int(rr * 255), int(gg * 255), int(bb * 255), a)
        return out

    for kind, key in (('atk', 'pvfx-atk-down'), ('def', 'pvfx-def-down')):
        frames_img = [recolor(tile, kind).crop((left, top, right, bottom)) for tile in tiles]
        out_sheet = Image.new('RGBA', (cw * len(frames_img), ch), (0, 0, 0, 0))
        frames_meta = []
        for i, frimg in enumerate(frames_img):
            out_sheet.paste(frimg, (i * cw, 0), frimg)
            bb = frimg.split()[-1].getbbox()
            frames_meta.append({
                'name': f'{key}/{i:03d}', 'index': i,
                'x': i * cw, 'y': 0, 'w': cw, 'h': ch,
                'durationMs': 90, 'contentBounds': list(bb) if bb else None,
            })
        vis = frames_img[1].split()[-1].getbbox() or (0, 0, cw - 1, ch - 1)
        anchor = {'x': (vis[0] + vis[2]) // 2, 'y': vis[3]}
        out = DEST / key
        out.mkdir(parents=True, exist_ok=True)
        out_sheet.save(out / 'sprites.png')
        atlas = {
            'key': key, 'image': 'sprites.png',
            'imageSize': [out_sheet.size[0], out_sheet.size[1]],
            'cellSize': [cw, ch], 'anchor': anchor, 'loop': True, 'blend': 'source-over',
            'frames': frames_meta, 'durationMs': len(frames_meta) * 90,
            'meta': {
                'sourcePack': 'pvfx-foundry', 'sourceId': 'ui/debuff-arrow',
                'source': f'PVFX Foundry 1.2.0 lit/grid ui/debuff-arrow, cropped and recolored ({kind}) as a looping aura',
                'licence': 'CC0-1.0', 'tier': 'lit', 'nativeFrameMs': 90,
                'pivot': [anchor['x'], anchor['y']], 'recolor': kind,
            },
        }
        (out / 'atlas.json').write_text(json.dumps(atlas, indent=2) + '\n')
        catalog.append({
            'key': key, 'sourceId': 'ui/debuff-arrow',
            'frames': len(frames_meta), 'frameMs': 90, 'loop': True,
            'size': [cw, ch], 'pivot': [anchor['x'], anchor['y']], 'blend': 'source-over',
        })
        print(key)




if __name__ == "__main__":
    main()
