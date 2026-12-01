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
    (DEST / "catalog.json").write_text(json.dumps({
        "pack": "pvfx-foundry",
        "version": "1.2.0",
        "tier": "lit",
        "licence": "CC0-1.0",
        "sheets": catalog,
    }, indent=2) + "\n")


if __name__ == "__main__":
    main()
