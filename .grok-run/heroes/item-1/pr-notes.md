# Heroes roster and Power

Pick a hero from the bottom row to inspect their equipment, train their signature skill or see where their stats come from. The screen shows individual Power and a formation total at both management window sizes. Rarity now has a name and a distinct border shape on hero cards and summon results.

## Defaults Phu can change

- The roster runs horizontally below the detail panel. Items opens first. The other tabs are Skills and Stats. Star-up, food, merging and Anoint share the Star-up / Anoint button. Release opens the selected bench hero at the Shard Altar.
- Roster order is fixed: formation heroes first (slot order), then everyone by Power, highest first; ties by displayed name. The sort dropdown is gone (a read-only "Order: Formation → Power" label replaces it); saves that stored the old sort still load and the field is dropped.
- Stats tab shows one line per stat as `hero + gear` (e.g. `ATK 184 + 31`): the hero number includes base, rarity, level, stars and Anoint; `+ N` is equipped items and is hidden when zero. Rows: HP, ATK, DEF, attacks/s, skill potency. Power stays in the header.
- Icons (Merchant-Shade CC0): Home tent, Heroes gold armour, Gear steel sword, Recruit grimoire, Quests red journal, gold coin stack, Normal scroll / purple Elite scroll, blue crystal shards, gem-book Tome; roles Tank plate armour, DPS copper sword, Support green potion. Formation, Stages, Settings and status icons unchanged.
- Common uses plain stone grey (#8a8f98), Rare uses notched blue (#4a86e8), Epic adds gems to notched purple (#a259ff), and Legendary uses ornate gold (#e8b44a) with a pulsing border. Reduced motion holds the gold highlight still.
- Offense is ATK × (12 / attack interval in ticks) × 10. Bulk is HP × 1 + DEF × 4. The skill multiplier is 1 + 0.5 × (Tome potency − 1). Round (offense + bulk) × role weight × skill multiplier once at the end. Formation Power sums the three rounded scores.
- Role weights are 1.0 for tank, warrior, ranger and mage, and 1.65 for support. Priest lands at 457 near the other Rare roles' average of 461. Their 301–622 spread exceeds the requested ±20% band even before support is included. The Power block is in `src/design-config.json`.

## How to try it

Open Heroes, wheel or drag across the roster, and select a card. Choose Stats to see each stat as hero + gear. In Items, pick an equipped slot to compare gear or review an upgrade. In Skills, review the next rank to see the Tome and gold cost. Star-up and release retain their existing spend and protection checks.

## Power samples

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

## Screenshots

- `docs/screenshots/heroes/heroes-1280-stats.png`
- `docs/screenshots/heroes/heroes-1280-items.png`
- `docs/screenshots/heroes/heroes-1280-skills.png`
- `docs/screenshots/heroes/heroes-1280-rarity.png`
- `docs/screenshots/heroes/heroes-960-stats.png`
- `docs/screenshots/heroes/heroes-1280-summon.png`
- `docs/screenshots/heroes/heroes-1280-icons-nav.png`
