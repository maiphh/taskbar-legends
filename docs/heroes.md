# Heroes

Open **Heroes** and pick a card from the bottom row. Its portrait, level, stars, banked copies, XP and Power appear above. F1, F2 and F3 mark the front, middle and rear formation slots. Formation Power sums those three heroes, including purchased upgrades that take effect in the next encounter.

| Control | What it opens |
| --- | --- |
| Items | Weapon, armor and charm slots. Choose a slot to compare, equip, transfer, unequip or upgrade. An upgrade opened from Heroes previews the cost and the current owner's Power gain before confirmation. |
| Skills | The signature description, current rank, next effects and Tome price. Review training to see the exact gold and Tome payment. Ability details also covers basic attacks and passives. |
| Stats | HP, ATK, DEF, attack interval, attacks per second and signature potency. The lower row shows how offense, bulk and both multipliers produce Power. |
| Star-up / Anoint | Banked copies, spare hero food, Acolytes, merging and Anoint. The existing review shows ingredients and gold before spending. |
| Release… | Opens the selected bench hero in the Shard Altar to review their payout. Formation and currently deployed heroes stay protected. The altar is also accessible from Recruit. |

The horizontal roster supports the mouse wheel, touch, dragging the cards and a scrollbar. Tab to a card and use Left, Right, Home or End to browse. Enter or Space selects it. Left and Right switch detail tabs when a tab has focus. Role and rarity filters also apply to the unowned recruitment previews at the end of the row.

**In formation** starts with formation slot order. **Rarity** runs from Legendary to Common. **Level** runs highest first. Within a tie, higher Power wins, then the displayed name in ascending order. Opening Heroes or choosing a new sort selects the first matching owned hero. The save stores the order. Existing accounts start with In formation.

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
offense   = ATK × (12 / attackIntervalTicks) × 10
bulk      = HP × 1 + DEF × 4
skillMult = 1 + 0.5 × (skillPotency − 1)
Power     = round((offense + bulk) × roleWeight × skillMult)
```

The `power` block in `src/design-config.json` holds all six weights, including the reference interval and role map. Tank, warrior, ranger and mage use 1.0. Support uses 1.65 as a proxy for healing. Skill potency comes from the existing Tome rank table. At rank 4, potency is 1.40 and the Power multiplier is 1.20.

Stats attributes each increase in order. Start with the hero's own base and rarity, apply level, add stars, add Anoint, then equip gear. Each column subtracts the previous step's rounded final stats, so the displayed changes add up exactly. The Tome column accounts for signature potency. Banked copies contribute when spent.

Rare has a hero in each of the five catalog roles. At level 1, one star and no gear, Priest scores 457 against a four-role average of 461. The other Rare heroes range from 301 to 622, a wider spread than ±20%. Bringing all five inside that band would require changing additional weights or the formula.

## Power samples

Run `npx tsx scripts/hero-power-table.ts` from the repository root to regenerate this table, the run artifact and the PR notes from the same core calculation.

<!-- hero-power-samples -->

| Hero | Rarity · role | Level | Stars | Anoint | Gear | Tome rank | HP / ATK / DEF | Interval¹ | Power |
| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ---: | ---: |
| Medieval Warrior 1 | common · warrior | 1 | 1 | 0 | — | 0 | 200 / 22 / 20 | 12 | 500 |
| Hero Knight 1 | rare · tank | 1 | 1 | 0 | — | 0 | 299 / 21 / 35 | 22 | 554 |
| Martial Hero 2 | rare · warrior | 1 | 1 | 0 | — | 0 | 230 / 25 / 23 | 10 | 622 |
| Huntress 2 | rare · ranger | 1 | 1 | 0 | — | 0 | 161 / 21 / 12 | 16 | 367 |
| Evil Wizard 1 | rare · mage | 1 | 1 | 0 | — | 0 | 173 / 16 / 12 | 24 | 301 |
| Priest | rare · support | 1 | 1 | 0 | — | 0 | 173 / 14 / 12 | 30 | 457 |
| Fantasy Warrior | epic · warrior | 1 | 1 | 0 | — | 0 | 333 / 27 / 41 | 22 | 644 |
| Medieval King 2 | legendary · tank | 1 | 1 | 0 | — | 0 | 480 / 26 / 64 | 24 | 866 |
| Fantasy Warrior | epic · warrior | 25 | 6 | 0 | — | 0 | 1814 / 145 / 220 | 22 | 3485 |
| Fantasy Warrior | epic · warrior | 25 | 6 | 0 | Starter weapon (+16 ATK) | 0 | 1814 / 161 / 220 | 22 | 3572 |
| Fantasy Warrior | epic · warrior | 25 | 6 | 1 | Starter weapon (+16 ATK) | 0 | 1905 / 169 / 231 | 22 | 3751 |
| Fantasy Warrior | epic · warrior | 25 | 6 | 1 | Starter weapon (+16 ATK) | 4 | 1905 / 169 / 231 | 22 | 4501 |

¹ Attack interval in simulation ticks.

<!-- end-hero-power-samples -->
