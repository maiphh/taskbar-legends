# Hero runes

Runes unlock when the account first clears stage **1-10**. Each hero can wear six runes, one in each numbered slot. The Runes tab shows the six-slot ring, active sets, and rune stat totals. Gear remains separate and has no sets.

| Slot | Main stat |
| --- | --- |
| 1 | Flat ATK |
| 2 | Flat SPD, ATK%, HP%, or DEF% |
| 3 | Flat HP |
| 4 | ATK%, HP%, DEF%, crit chance, or crit damage |
| 5 | Flat DEF |
| 6 | ATK%, HP%, DEF%, crit chance, or crit damage |

The allowed main stats within each flexible slot have equal weight. Their ranges are in `runes.mainBySlot` in the design config. Flat ATK, HP and DEF gain 1.2% per drop stage after stage 1; flat SPD does not. Main stats gain 18% of their +0 roll per successful enhancement level, reaching 3.7 times that roll at +15. Gear and rune SPD together are capped at 70% above the hero's base SPD.

Common runes begin with 0 substats, Rare with 1, Epic with 2, and Legendary with 3. Substats come from ATK%, HP%, DEF%, flat SPD, crit chance, and crit damage. A rune never repeats a substat or uses its main stat as a substat. A successful enhance into +3, +6, +9 or +12 adds one eligible substat until the rune has four. Later milestones add one roll to a random existing substat. Each roll uses the configured range; failed enhancements do not roll.

## Sets

A set activates at two worn pieces and gains its four-piece effect at four. Both bonuses apply at four. Six of one set counts once at each tier. Any mix of sets across the six slots is valid.

| Set | 2 pieces | 4 pieces (additional) |
| --- | --- | --- |
| Swift | SPD +8% | SPD +12% |
| Might | ATK +10% | ATK +15% |
| Ward | HP +10% | Shield worth 15% maximum HP at battle start |
| Fury | Crit chance +6% | Crit damage +30% |
| Vigor | Healing received +15% | Heal 3% maximum HP at the start of each own turn |
| Focus | Skill potency +8% | Skill potency +15% |
| Leech | Lifesteal 6% of HP damage dealt | Lifesteal +10% |
| Bastion | DEF +12% | Damage taken -8% |

Shields use the existing shield pool. Healing received scales direct heals and lifesteal. Focus scales skill damage, healing and shields. Vigor's turn heal uses the normal heal path. Bastion reduces damage after defenses and status reductions.

## Drops, bag, and enhancement

Each eligible first clear awards a rune. Repeat campaign clears and offline campaign clears roll the configured chance independently on the rune drop stream. Sets and slots are uniform; rarities are 55% Common, 30% Rare, 12% Epic and 3% Legendary. The rune bag is separate from the 50-item gear bag and holds 120. A locked or equipped rune is protected. On overflow, the lowest estimated Power rune that is free and unlocked is salvaged first; an incoming weaker rune is salvaged instead. If every bag rune is protected, the incoming rune is salvaged. Manual salvage also requires a free, unlocked rune. Gold returned is `round(8 × rarity multiplier + 8% of gold spent on the rune)`.

Enhancement costs `round(35 × gear stage scaling^(dropStage−1) × rarity multiplier × next level^1.35)` gold per attempt. The success table is the same as gear: +1 through +5 always succeed; +6 through +15 decrease from 90% to 50%. Failure costs gold without lowering the level. Auto Enhance can target +3, +6, +9, +12 or +15 and stops at its target, when the next attempt is unaffordable, at the maximum, or at the 10,000 attempt safety limit. Successful rune enhancements count toward the same guide and daily upgrade counters as gear.

**Use best runes** considers free bag runes plus this hero's current runes. It never takes a rune from another hero. It starts with the best Power choice in each slot, then tries paired replacements to capture two-piece sets. Power includes main and substats, set stat bonuses, and small estimates for shield, healing, lifesteal, damage reduction and skill potency. Equipping a specific rune transfers it from another hero. Unequip all empties this hero's six slots; equipped runes already count toward the bag cap.

Rune drop and rune enhancement each have their own saved seeded RNG stream. They cannot consume combat, gear-drop or gear-enhancement rolls. Save format v3 adds rune fields; loading an older v1 or v2 save gives every hero six empty slots, an empty rune bag and fresh rune streams derived from the account seed.

## Seven day reference economy, seed 1

| Measure | Gear UI baseline (1.15.0) | Runes (1.16.0) |
| --- | ---: | ---: |
| Gold earned | 3,537,443 | Pending final tuning |
| Losses | 32 | Pending final tuning |
| Boss failures | 8 | Pending final tuning |
| Runes dropped | 0 | Pending final tuning |
