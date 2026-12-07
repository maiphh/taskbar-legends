# Heroes

Open **Heroes** and pick a card from the bottom row. Its portrait, level, evolve rank (`Lv 32 · E2`), XP and Power appear above. F1, F2 and F3 mark the front, middle and rear formation slots. Formation Power sums those three heroes, including purchased upgrades that take effect in the next encounter. Level Up, Evolve, Rations, and each hero's own Stone are specified in [Level Up and Evolve](progression.md).

| Control | What it opens |
| --- | --- |
| Items | Weapon, armor and charm slots. Choose a slot to compare, equip, transfer, unequip or upgrade. An upgrade opened from Heroes previews the cost and the current owner's Power gain before confirmation. |
| Skills | The signature description, current rank, next effects and Tome price. Review training to see the exact gold and Tome payment. Ability details also covers basic attacks and passives. |
| Level Up | Current level, the XP bar, and Basic / Fine / Rich Ration counts. Feed one, feed to the next level, or feed to the cap. Battle XP still applies. |
| Evolve | The E0–E6 track, that hero's Stone count, and a confirm sheet with the gold and Stone cost, before→after HP/ATK/DEF, and any E2 or E4 text. |
| Stats | One line per stat as `hero + gear`, e.g. `ATK 184 + 31`. The hero number already includes base, rarity, level, and evolve rank; the green `+ N` is what equipped items add and is left out when nothing adds to that stat. Rows: HP, ATK, DEF, SPD, crit chance, crit damage and skill potency (Tome rank, and the E2 multiplier once earned). Power stays in the header. |
| Release… | Opens the selected bench hero in the Shard Altar to review their payout. Formation and currently deployed heroes stay protected. The altar is also accessible from Recruit. |

The horizontal roster supports the mouse wheel, touch, dragging the cards and a scrollbar. Tab to a card and use Left, Right, Home or End to browse. Enter or Space selects it. Left and Right switch detail tabs when a tab has focus. Role and rarity filters also apply to the unowned recruitment previews at the end of the row.

The roster has one fixed order, shown as **Order: Formation → Power**: formation heroes first in slot order (F1, F2, F3), then everyone else by Power, highest first; equal Power falls back to the displayed name. Opening Heroes selects the first matching owned hero. There is no sort setting any more; saves written while the earlier sort dropdown existed still load and the old `heroSort` field is dropped on load.

## Rarity frames

| Tier | Frame colour | Shape and motion |
| --- | --- | --- |
| Common | Stone grey `#8a8f98` | Square corners |
| Rare | Blue `#4a86e8` | Stepped notches |
| Epic | Purple `#a259ff` | Notches and light corner gems |
| Legendary | Gold `#e8b44a` | Gold corner ornaments and a pulsing rim on the roster and detail portrait |

The rarity name accompanies each frame. The system and game reduced-motion settings hold the Legendary rim at a static highlight. The roster, detail portrait, formation slots and recruit results reuse transparent nine-slice borders derived from the dungeon panel. Edit `heroFrames` in `src/ui-tokens.json` and run `python3 scripts/hero-frames.py` to rebake the four CC0 tiles.

## Power

Power estimates the strength of one hero using their rounded final stats. Combat progression and party presets continue to use their existing calculations.

```text
offense   = ATK × (SPD / 165) × 10 × (1 + critChance × (critDamage − 1))
bulk      = HP × 1 + DEF × 4
skillMult = 1 + 0.5 × (skillPotency − 1)
Power     = round((offense + bulk) × roleWeight × skillMult)
```

The `power` block in `src/design-config.json` holds all six weights, including the reference SPD and role map. Tank, warrior, ranger and mage use 1.0. Support uses 1.65 as a proxy for healing. Skill potency is the Tome rank potency times 1.20 once the hero is E2 or higher. At rank 4 and E2+, potency is 1.68 and the Power multiplier is 1.34. At rank 4 before E2, potency is 1.40 and the Power multiplier is 1.20. E0 with no Tomes stays at 1.00.

The Stats tab splits each final stat into the hero's own value (computed with no gear equipped) and the gear difference, so `hero + gear` always equals the final stat Power uses. Tome ranks and the E2 multiplier show up as skill potency. HP, ATK, and DEF already include the evolve multiplier.

Gear that raises SPD improves both Power and turn frequency. [Formation turn rules](turns.md)

## Power samples

Run `npx tsx scripts/hero-power-table.ts` from the repository root to regenerate this table, the run artifact and the PR notes from the same core calculation.

<!-- hero-power-samples -->

| Hero | Rarity · role | Level | Evolve | Stones | Gear | Tome rank | HP / ATK / DEF | SPD | Power |
| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ---: | ---: |
| Medieval Warrior 1 | common · warrior | 1 | 0 | 0 | — | 0 | 200 / 22 / 20 | 98 | 415 |
| Hero Knight 1 | rare · tank | 1 | 0 | 0 | — | 0 | 299 / 21 / 35 | 92 | 559 |
| Martial Hero 2 | rare · warrior | 1 | 0 | 0 | — | 0 | 230 / 25 / 23 | 112 | 497 |
| Huntress 2 | rare · ranger | 1 | 0 | 0 | — | 0 | 161 / 21 / 12 | 104 | 346 |
| Evil Wizard 1 | rare · mage | 1 | 0 | 0 | — | 0 | 173 / 16 / 12 | 112 | 333 |
| Priest | rare · support | 1 | 0 | 0 | — | 0 | 173 / 14 / 12 | 115 | 530 |
| Fantasy Warrior | epic · warrior | 1 | 0 | 0 | — | 0 | 333 / 27 / 41 | 94 | 655 |
| Medieval King 2 | legendary · tank | 1 | 0 | 0 | — | 0 | 480 / 26 / 64 | 82 | 868 |
| Fantasy Warrior | epic · warrior | 25 | 6 | 0 | — | 0 | 2086 / 167 / 253 | 94 | 4486 |
| Fantasy Warrior | epic · warrior | 25 | 6 | 0 | Starter weapon (+16 ATK) | 0 | 2086 / 183 / 253 | 94 | 4589 |
| Fantasy Warrior | epic · warrior | 25 | 6 | 0 | Starter weapon (+16 ATK) | 4 | 2086 / 183 / 253 | 94 | 5590 |

<!-- end-hero-power-samples -->

## Icons

Navigation, wallet and role icons use Merchant-Shade's CC0 16×16 icons (`scripts/merchant-shade-icons.py`): Home tent, Heroes gold armour, Gear steel sword, Recruit grimoire, Quests red journal (own insignia slot), gold coin stack, Normal ticket scroll and purple Elite scroll, blue crystal shards, gem-book Tome, Tank plate armour / DPS copper sword / Support green potion roles, Basic/Fine/Rich rations (tavern bread, ham, roast), and the hero Stone gem (cave red gem, badged with that hero's existing face crop). Roster cards, the hero header, formation and the canvas summon result all draw the same role PNGs. Formation, Stages, Settings and the status icons are unchanged. Credits are in `docs/asset-licenses.md` and `CREDITS.md`.
