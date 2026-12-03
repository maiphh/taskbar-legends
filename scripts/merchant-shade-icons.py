"""Trial: rebuild UI icons from Merchant-Shade CC0 16x16 sheets (nearest-neighbour crops)."""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
RAW = Path('/workspace/game-assets/idle-battler/raw/16x16-mixed-rpg-icons')
VENDORED = ROOT / 'public/assets/icons/16x16-mixed-rpg-icons'
UI = ROOT / 'public/ui'

def sheet(name: str) -> Image.Image:
    path = VENDORED / name if (VENDORED / name).exists() else RAW / name
    return Image.open(path).convert('RGBA')

def cell(name: str, row: int, col: int) -> Image.Image:
    return sheet(name).crop((col * 16, row * 16, col * 16 + 16, row * 16 + 16))

PICKS = {
    'home': ('pixelquest16-oct-2025-camping.png', 0, 0),   # tent (camp)
    'heroes': ('armours.png', 15, 8),                        # gold plate armour
    'gear': ('weapons.png', 4, 2),                           # steel sword
    'recruit': ('books.png', 10, 12),                        # gold-bound grimoire
    'quests': ('books.png', 4, 3),                           # red journal
    'ticket': ('pixelquest16-aug-2025-tavern.png', 0, 6),    # scroll
    'gold': ('pixelquest16-aug-2025-tavern.png', 0, 5),      # coin stacks
    'shard': ('pixelquest16-july-2025-cave.png', 1, 1),      # blue crystal
    'tome': ('books.png', 8, 10),                            # blue skill tome
    'role-tank': ('armours.png', 13, 4),                     # steel plate
    'role-dps': ('weapons.png', 4, 4),                       # copper sword
    'role-support': ('potions.png', 4, 8),                   # green potion
    # Level Up rations and Evolve materials. Crops only; no recolour.
    'ration-basic': ('pixelquest16-aug-2025-tavern.png', 0, 1),  # bread loaf
    'ration-fine': ('pixelquest16-aug-2025-tavern.png', 0, 2),     # ham
    'ration-rich': ('pixelquest16-aug-2025-tavern.png', 0, 3),     # roast
    'stone': ('pixelquest16-july-2025-cave.png', 1, 3),            # red gem
    'essence': ('pixelquest16-july-2025-cave.png', 1, 2),          # green gem
}

def main() -> None:
    icons = {key: cell(*pick) for key, pick in PICKS.items()}
    for key in ('gold', 'shard', 'tome', 'ticket', 'role-tank', 'role-dps', 'role-support', 'ration-basic', 'ration-fine', 'ration-rich', 'stone', 'essence'):
        icons[key].save(UI / f'icon-{key}.png')
    # insignia: home, heroes, formation(kept), gear, recruit, stages(kept), settings(kept), ticket, quests(new slot 8)
    old = Image.open(UI / 'dungeon/insignia.png').convert('RGBA')
    oldcell = lambda i: old.crop((i * 16, 0, i * 16 + 16, 16))
    slots = [icons['home'], icons['heroes'], oldcell(2), icons['gear'], icons['recruit'], oldcell(5), oldcell(6), icons['ticket'], icons['quests']]
    out = Image.new('RGBA', (16 * len(slots), 16))
    for i, img in enumerate(slots):
        out.alpha_composite(img, (i * 16, 0))
    out.save(UI / 'dungeon/insignia.png')

if __name__ == '__main__':
    main()
