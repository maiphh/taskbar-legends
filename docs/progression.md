# Level Up and Evolve

Balance **1.17.0** replaces stars, Anoint, banked copies, Merge Acolytes, and feeding heroes as food. Skill Tomes, the Shard Altar (release and shop), and Release stay. Numbers live in `src/design-config.json` under `heroProgression`, `halls.rationChances`, `shardAltar`, and `quests.milestones`. If this page and the config disagree, the config wins.

## Level Up

Combat and offline XP are unchanged. Level cap is **50** for every rarity. XP to the next level is `round(4000 × L^1.3)`. XP past the cap is not stored, and a hero already at 50 does not consume Rations.

**Rations** grant XP with no gold fee:

| Size | XP |
| --- | ---: |
| Basic | 4,000 |
| Fine | 20,000 |
| Rich | 80,000 |

Actions (`feedRations`): feed one ration of a chosen size; **To next level** spends the fewest rations that cross the next threshold (ties prefer less overflow XP, then more Basic); **To cap** repeats that plan until level 50 or the bag is empty. Overflow on the ration that crosses a threshold carries into later levels. The ration that crosses the cap is still consumed; further rations are not. Battle XP still applies.

Sources:

- **Hall of Embers.** Each online clear rolls the floor's Basic / Fine / Rich chances on the saved halls loot stream, then the usual ticket roll. The call count matches the old Acolyte roll, so combat, gear, and rune streams are unchanged. Higher floors bias toward Fine and Rich. Hexes still drop Skill Tomes only.
- **Campaign.** About 5% of stage clears grant one Basic. The check is a hash of the account seed, stage, and tick. It does not draw `state.rng`. Each chest also grants one Basic before the gear rolls, with no extra random draw.
- **Offline.** Expected Embers ration rates and the campaign Basic chance accrue as carried fractions, the same way Acolyte fractions used to.
- **Shard Altar.** The daily shelf sells a Basic pack (+10) and a Fine pack (+5) at the old 3★ / 4★ Acolyte prices (30 shards + 2,000 gold, and 80 shards + 8,000 gold), plus the existing Tome and ticket offers.

## Evolve

The first copy of a hero is **E0**. Every later copy of an owned hero below E6 becomes one **Stone** of that hero. The player-facing name is the short hero name plus Stone: Priest Stone, Warrior 2 Stone, Martial 1 Stone, Wizard Stone. Rank E(n) costs **1 of that hero's own Stone** and gold, for every rarity:

| Rank | Gold | Cumulative HP / ATK / DEF |
| --- | ---: | ---: |
| E0 | — | 1.00× |
| E1 | 3,000 | 1.08× |
| E2 | 7,500 | 1.16× |
| E3 | 18,000 | 1.32× |
| E4 | 37,500 | 1.40× |
| E5 | 75,000 | 1.60× |
| E6 | 150,000 | 1.84× |

E6 matches the retired 6★ Anoint III factor `1 + 0.12×5 + 0.08×3 = 1.84`. The multiplier replaces `perStar` / `perAnoint` on **HP, ATK, and DEF only**. SPD and crit were outside the old factor and stay outside this one. Flat gear is added after the multiplier; percent gear still multiplies the total. Reaching E6 from E0 costs 291,000 gold and 6 stones. The fees are 1.5× the first tuned set (2,000 / 5,000 / 12,000 / 25,000 / 50,000 / 104,000), with E6 set to a round 150,000 rather than 156,000, so Evolve is a bigger gold sink and the 7-day reference hoard lands back on the 1.16.0 baseline (see the economy check below). Gear enhancement `costBase` is 65 (was 95) so the reference player can still afford Evolve: it is paid after equipped upgrades, and the cheaper climb to +15 offsets that fee.

**E2** multiplies signature potency by **1.20**. That factor stacks with Skill Tome rank: `potency = tomePotency × (evolve ≥ 2 ? 1.2 : 1)`. Rank 0 is tome potency 1, so E2 alone is 1.20. Rank 4 (1.40) at E2 or higher is 1.68. The product scales the signature's existing coefficient, splash, heal, shield, and ATK/DEF modifier fields.

**E4** adds one data-driven signature change per hero (`heroes[].evolveE4 = { kind, value, text }`). Combat applies it after the potency scale: the configured `value` is added to the matching field (cooldown is added and clamped at 0; extra cleave targets are added). Buff and weaken magnitudes live in the status catalog, so those two kinds add `value` after `catalogMagnitude × potency` instead of reading the scaled ability field. Each row below is the effect a player sees at E4.

| Hero | Kind | Change | Why it fits |
| --- | --- | --- | --- |
| Medieval Warrior 2 | shield +0.08 | Shield gains 8% max HP | The guardian shield lasts longer into the next hit. |
| Huntress 1 | coefficient +0.35 | Signature shot hits harder | A single-target shot spends the anchor on damage. |
| Wizard | splash +0.25 | Fireball splash hits harder | The kit's second hit is the part that was light. |
| Medieval Warrior 1 | coefficient +0.30 | Strike hits harder | The cleave's main hit is the signature. |
| Medieval Warrior 3 | +1 target | Cleave hits one extra foe | Wide cleave already splashes; E4 adds a body. |
| Martial Hero 1 | coefficient +0.40 | Duelist burst hits harder | A focused burst has no splash to grow. |
| Hero Knight 1 | heal +0.08 | Self-heal restores 8% more max HP | The bruiser's sustain is the signature. |
| Martial Hero 2 | cooldown −1 | Quick burst recovers sooner | The short cooldown is the kit's identity. |
| Huntress 2 | coefficient +0.40 | Long shot hits harder | The long shot is a single heavier hit. |
| Evil Wizard 1 | def strip +0.10 | Hex strips more defense | The hex's job is the defense break. |
| Priest | heal +0.25 | Burst heal is stronger | The only dedicated healer spends E4 on the burst. |
| Hero Knight 2 | shield +0.08 | Shield gains 8% max HP | The wide shield is the epic tank's signature. |
| Medieval King 1 | attack buff +0.08 | Banner grants more attack | The banner's attack buff is the whole skill. |
| Fantasy Warrior | heal +0.05 | Burst restores more health | Blood Strike already hits; E4 grows the heal. |
| Evil Wizard 2 | splash +0.25 | Wide fireball splash hits harder | The wide splash is the signature's second hit. |
| Medieval King 2 | shield +0.08 | Shield gains 8% max HP | The heavy shield is the legendary tank's signature. |
| Martial Hero 3 | coefficient +0.50 | Heavy burst hits harder | The heavy single burst has one number to raise. |
| Evil Wizard 3 | def strip +0.10 | Defense break strips more defense | The break is already a defense-down; E4 deepens it. |

There is no Essence substitute and no Essence currency. A hero cannot evolve without their own Stone.

Where extra copies go after E6: the Shard Altar shard rate for that rarity (`shardAltar.releaseShards`). No Skill Tome.

| Rarity | Shards per extra copy at E6 | Shards per release | Bonus Tomes per release |
| --- | ---: | ---: | ---: |
| Common | 10 | 10 | 0 |
| Rare | 25 | 25 | 0 |
| Epic | 50 | 50 | 1 |
| Legendary | 80 | 80 | 2 |

Releasing a bench hero pays the shard and Tome columns.

## Quests

The old Anoint and 6★ milestones keep their rewards under new ids:

| Milestone | Target | Reward |
| --- | ---: | --- |
| Reach E2 | evolve rank 2 | 1 Elite ticket |
| Reach E6 | evolve rank 6 | 2 Normal tickets |

`bestEvolve` is the highest rank reached on the roster.

## Migration

Save format is **v4**. A save migrates when any hero still has `stars` or the material bag still has `acolytes`.

- Every hero becomes E0 with 0 stones, then courtesy and banked copies apply.
- `pendingStars` become that many of that hero's Stones. Stones are not refunded for a courtesy rank.
- Anoint III becomes **E6**. A 6★ hero who is not Anoint III becomes **E5**. Anyone else stays E0.
- Acolytes convert in bulk: each 1★ or 2★ becomes **2 Basic**, each 3★ or 4★ becomes **1 Fine**, each 5★ or 6★ becomes **1 Rich**.
- Stars, `anointRank`, the Acolyte bag, and Acolyte hall fractions are dropped. A carried Tome fraction is kept. Ration fractions start at 0.
- A leftover `materials.essence` balance converts 1:1 into shards (the floor of a positive amount) and the field is removed. A stored pull receipt whose reward was `essence` is rewritten to `shards`. New saves do not write Essence.
- Quest progress: `bestEvolve` is the max of the migrated roster and the old milestone courtesy (Anoint III → 6, else 6★ → 5, else 0). A claimed `anoint` id becomes `evolve2` and a claimed `stars` id becomes `evolve6`, so the replacement reward is not granted twice.

## Hero screen

Heroes → a hero → **Level Up** or **Evolve**, beside Items, Runes, and Skills.

Level Up shows the level, an XP bar (current / next), and three ration pills. Each pill has the food icon, the size, how many are owned, the XP it grants, and Feed. **To next level** and **To cap** sit under the pills. A disabled control says why (no rations of that size, not enough to reach the next level, or the level cap). At level 50 the bar is full and the screen says rations are not spent. A note says battle XP still applies.

Evolve is a horizontal E0–E6 track. The current rank is highlighted. E2 and E4 are larger: E2 reads `+20% <signature skill> potency` and E4 reads that hero's `evolveE4.text`. The other ranks show the cumulative stat percent (`+8%` through `+84%`). The wallet shows that hero's Stones (for example `2 Wizard Stones`) beside the shared red-gem icon with a small portrait badge, and the gold for the next rank. The pay line reads `Next rank pays 1 Wizard Stone.` The button is **Evolve**. A hero who is short reads `Need a Priest Stone.` (or `Need an Evil Wizard 1 Stone.` when the name starts with a vowel). Confirm lists the gold and the named Stone, HP / ATK / DEF before and after, and the anchor text when the next rank is E2 or E4. Escape, Cancel, and Confirm are real buttons; focus stays in the sheet and returns to the button that opened it. After E6 the screen says extra copies become that rarity's shard payout (10 common, 25 rare, 50 epic, or 80 legendary).

Roster cards, formation slots, the home party, and the hero portrait read `Lv 32 · E2`. A duplicate pull reads `+1 Priest Stone` (the short name of that hero). At E6 it reads `+N shards` for that rarity. Recruit's odds note says copies grant that hero's Stone, and at E6 they become that rarity's shards.

Ration and stone icons are CC0 crops from Merchant-Shade (tavern bread, ham, and roast; cave red gem). Each Stone icon is that gem with the hero's existing face crop layered on it in CSS. No new art file. See `docs/asset-licenses.md`.

## Reference policy

On each economy change the reference player pulls, equips, enhances equipped runes, then spends gold on equipped gear upgrades. Evolve buys the next rank only with gold those upgrades cannot use, and only when that hero already holds their own Stone. It then feeds **To next level** to the lowest-level party hero until a feed fails. It does not buy Altar ration packs. The headless sim command is `npx tsx scripts/sim.ts --policy reference --days 7` with seed 1.

## Economy check (seed 1, 7 days, reference policy)

Baseline is config 1.16.0 (`.grok-run/evolve/econ-main.json`). That reference player never bought stars or Anoint, so the party stayed at 1★ (`hk2`, `wiz`, `priest`, all level 49). The 1.17.0 columns use the same command after Essence was removed: first at the original evolve fees (2k/5k/12k/25k/50k/104k), then at the current fees, raised 1.5× (3k/7.5k/18k/37.5k/75k/150k; E6 is a round 150k, not 156k).

| Metric | 1.16.0 | 1.17.0, original fees | 1.17.0, 1.5× fees | 1.5× vs 1.16.0 |
| --- | ---: | ---: | ---: | ---: |
| Gold earned | 3,913,559 | 4,096,825 | 4,096,586 | +4.68% |
| Gold balance | 2,257,872 | 2,365,468 | 2,246,056 | −0.52% |
| Gold spent | 1,655,687 | 1,731,357 | 1,850,530 | +11.8% |
| Losses | 31 | 19 | 19 | −12 |
| Boss failures | 10 | 10 | 10 | 0 |
| Final stage | Hexes F1 (cleared 2-10) | Hexes F1 (cleared 2-10) | Hexes F1 (cleared 2-10) | same |
| Party levels | 49 / 49 / 49 | 50 / 50 / 50 | 50 / 50 / 50 | +1 |
| Party evolve | — | E6 / E6 / E6 | E6 / E5 / E6 | — |
| Party power | 6,646 | 8,961 | 8,825 | +32.8% |

At 1.5× fees the gold balance lands back on the 1.16.0 baseline (−0.5%) instead of 4.8% above it, and the Wizard stops at E5 by day 7. Evolve spend on the party was 723,000 (E6 + E5 + E6), up from 594,000 at the original fees. Day-end levels (baseline → 1.17.0): 5→7, 12→19, 26→29, 34→36, 40→42, 45→47, 49→50; the fee change does not move them. The day-2 gap is the early hall unlock; the XP curve then pulls the trails back together.
