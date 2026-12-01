"""Retint the dungeon panel and cut four transparent 48px portrait border tiles."""
import json
from pathlib import Path
from PIL import Image, ImageColor, ImageDraw

root = Path(__file__).resolve().parents[1]
art = root / "public/ui/dungeon"
source = Image.open(art / "panel.png").convert("RGB")
colors = json.loads((root / "src/ui-tokens.json").read_text())["heroFrames"]
for tier, color in colors.items():
    tile = Image.new("RGBA", source.size)
    rgb = ImageColor.getrgb(color)
    light = tuple((c + 255) // 2 for c in rgb)
    dark = tuple(c // 2 for c in rgb)
    for y in range(48):
        for x in range(48):
            value = source.getpixel((x, y))[0]
            if value != 34:
                tile.putpixel((x, y), (*({19: dark, 69: rgb, 118: light}[value]), 255))
    corner = Image.new("RGBA", (8, 8))
    pen = ImageDraw.Draw(corner)
    for i in range(8):
        edge = 0 if tier == "common" else max(0, 4-i)
        pen.line((edge, i, edge+1, i), fill=color)
        pen.line((i, edge, i, edge+1), fill=color)
    if tier in ("epic", "legendary"):
        pen.polygon([(4, 2), (6, 4), (4, 6), (2, 4)], fill=light)
    if tier == "legendary":
        pen.line((7, 2, 7, 7, 2, 7), fill=color)
        pen.point((4, 4), fill="white")
    for x in (0, 40):
        for y in (0, 40):
            piece = corner.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if x else corner
            tile.paste(piece.transpose(Image.Transpose.FLIP_TOP_BOTTOM) if y else piece, (x, y))
    tile.save(art / f"hero-{tier}.png")
