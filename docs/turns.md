# Speed, turn order and skills

In balance 1.14.1, SPD determines how often a unit acts. On each turn, a hero uses a ready signature if it has a useful target. Otherwise it uses its basic attack (A1). A faster hero also gets its signature back sooner because its own turns arrive sooner.

## Reading the lane

Read the portraits from left to right. The gold outline marks the actor whose action is playing. Teal borders mark heroes and coral borders mark enemies. The next portraits forecast turns using the current SPD and action points (AP). A fast unit can appear more than once. A hit that kills a target or changes its speed updates the forecast. The strip sits in the HUD above the battlefield and works with reduced motion.

On a hero portrait, a green pip means the signature is off cooldown. A number shows how many more completed turns the hero needs before its signature becomes available. These badges show the hero's current cooldown. The thin gold line by each unit's HP shows its current AP.

## SPD and action points

Each hero has its own base SPD, set in `combat.turns.heroSpd` by character rather than by role. Heavy shield tanks are the slowest, bruisers and cleavers sit in the middle, and duelists, rangers, buffers and healers are quicker. Heroes in the same role can differ.

| Hero | Role | Kit | Base SPD |
| --- | --- | --- | ---: |
| Medieval King 2 (mk2) | Tank | Heavy guardian shield | 82 |
| Hero Knight 2 (hk2) | Tank | Wide guardian shield | 86 |
| Medieval Warrior 2 (mw2) | Tank | Guardian shield | 90 |
| Hero Knight 1 (hk1) | Tank | Self-healing bruiser | 92 |
| Fantasy Warrior (fw) | Warrior | Bruiser, self-sustain | 94 |
| Medieval Warrior 3 (mw3) | Warrior | Wide cleave | 95 |
| Medieval Warrior 1 (mw1) | Warrior | Cleave | 98 |
| Evil Wizard 2 (ew2) | Mage | Wide fireball | 98 |
| Martial Hero 3 (mh3) | Warrior | Heavy single burst | 102 |
| Wizard (wiz) | Mage | Fireball | 104 |
| Huntress 2 (hu2) | Ranger | Long-range shot | 104 |
| Martial Hero 1 (mh1) | Warrior | Duelist burst | 106 |
| Huntress 1 (hu1) | Ranger | Ranged burst | 110 |
| Evil Wizard 3 (ew3) | Mage | Defense break | 110 |
| Evil Wizard 1 (ew1) | Mage | Weaken | 112 |
| Martial Hero 2 (mh2) | Warrior | Quick burst | 112 |
| Priest (priest) | Support | Healer | 115 |
| Medieval King 1 (mk1) | Warrior | Rally buffer | 116 |

Enemies and bosses already have their own entries in `combat.turns.enemySpd`:

| Enemy | Base SPD |
| --- | ---: |
| Assassin | 110 |
| Archer, bomber | 100 |
| Grunt, brute | 95 |
| Gorm (boss_ch1), Nyx (boss_ch2) | 95 |

Equipment currently supplies percentage SPD through charms. Each upgrade level adds 15% of the charm's rolled bonus. A 6% speed charm on Medieval Warrior 1 (98 SPD) gives **98 + 6** in Heroes → Stats.

```text
geared SPD = round(base SPD × (1 + total equipped speed bonus))
battle SPD = round(geared SPD × (1 + SPD Up) × (1 − SPD Down))
AP gained per fill step = round(battle SPD × 5.6)
```

Rally grants its ally SPD Up (+30%) alongside ATK Up for two of that ally's turns. SPD Down (−30%) slows subsequent fills. Both modifiers use the geared speed, apply multiplicatively when both are present, and leave accumulated AP intact.

All units enter an encounter at zero AP. While an action, recovery or entry march occupies the lane, the meters wait. If anyone is already at 10,000 AP, one unit takes its turn. Otherwise all living units with unlocked meters gain one fill step. Among ready units the highest AP wins, then higher battle SPD, then party before enemies, then lower formation slot. The winner spends its entire bar, including on a skipped turn. Other units keep their AP. At the default multiplier, 100 SPD fills in 18 steps and 200 SPD fills in nine.

## Skills and status duration

Signatures start ready each encounter. Heroes carry their cooldowns across waves. Readiness includes the existing target conditions. For example, Priest saves Restoration until an ally is below 80% HP. A basic heal or bolt remains available while waiting. A missed target or a heal that restores no HP leaves its signature available.

A signature starts its cooldown when it commits at impact. Cooldowns drop by one after the owner resolves its action, including the cast itself. A three-turn signature used on turn 1 can next cast on turn 4. Enemy actions, clock ticks, and the caster's recovery animation do not reduce it. Stun and sleep skip the action and freeze skill cooldowns for that turn. Petrification locks AP fill and also freezes cooldowns if a full bar is spent under petrification.

Status durations count the carrier's turns. Recovery and damage-over-time resolve at turn start. A skipped turn still ages the carrier's statuses. A self-applied effect keeps its full duration on the turn it lands. Guardian shields last two owner turns or until absorbed. Damage, healing and status changes still land on the action timeline's impact tick.

### Cooldown conversion

The old columns record the authored mana cost and cooldown in seconds. These are historical settings, not measured cast intervals. The new values use two, three or four turns for old costs of 40, 60 or 80, plus one turn for skills formerly set to eight seconds or longer.

| Hero | Skill | Old mana | Old cooldown (s) | New cooldown (owner turns) |
| --- | --- | ---: | ---: | ---: |
| mw2 | guardian-shield | 60 | 6 | 3 |
| hk1 | bruiser-heal | 60 | 8 | 4 |
| mw1 | cleave | 60 | 6 | 3 |
| hu1 | ranged-burst | 60 | 6 | 3 |
| priest | priest-burst-heal | 60 | 5 | 3 |
| ew1 | weaken | 60 | 7 | 3 |
| mk1 | banner-buff | 60 | 7 | 3 |
| wiz | fireball | 80 | 6 | 4 |
| mw3 | wide-cleave | 80 | 7 | 4 |
| mh1 | focused-burst | 60 | 6 | 3 |
| mh2 | quick-burst | 40 | 4 | 2 |
| hu2 | long-range-burst | 60 | 7 | 3 |
| hk2 | wide-guardian-shield | 60 | 8 | 4 |
| fw | bruiser-burst-heal | 60 | 8 | 4 |
| ew2 | wide-fireball | 80 | 7 | 4 |
| mk2 | heavy-guardian-shield | 80 | 10 | 5 |
| mh3 | heavy-single-burst | 80 | 8 | 5 |
| ew3 | defense-break | 60 | 8 | 4 |
| Bomber | bomber-blast | — | 6 | 3 |

The bomber commits at its telegraph and ticks its cooldown when the marked area resolves. Assassin marks, boss basic-hit patterns and one-time HP-triggered enrage retain their triggers. Guardian intercept was already retired from formation combat. Its former 8/10/6-second definitions now read 4/5/3 turns for mw2/hk2/mk2. Tome ranks already increased potency only. They continue to give 110/120/130/140% signature potency. Direct AP pushes and reductions are deferred.

## Power, saves and simulation

The offense part of displayed Hero Power is `ATK × (SPD / 165) × 10 × (1 + critChance × (critDamage − 1))`. HP, DEF, role and Tome modifiers still contribute to the total. The reference SPD of 165 keeps base Power on a comparable scale. The reference player's reported partyPower is the separate progression score used for retry decisions.

Save v2 accepts 1.13.0 combat units. Loading reconstructs missing SPD from the saved roster and gear, ignores retired mana and absolute cooldown deadlines, and preserves committed action timing. New saves carry outstanding cooldowns in turns. Offline farming learns clear times from fights under the new resolver and checks the formation's SPD when reusing them. Away-time rewards still follow the game's offline farm rules. Visible frames and accelerated headless playback run the same combat steps and consume the same seeded rolls.

## Seven-day economy

Seed 1, reference policy, default rules. The farm-clear row is the range of the final ten samples.

| Metric | 1.13.0 | 1.14.0 (role SPD) | 1.14.1 (character SPD) |
| --- | ---: | ---: | ---: |
| Gold earned | 3,508,998 | 3,547,501 | 3,542,304 (−0.15% vs 1.14.0) |
| Final stage | Hexes F1 | Hexes F1 | Hexes F1 |
| Highest cleared | 2-10 | 2-10 | 2-10 |
| Party power | 5,168 | 4,690 | 4,507 |
| Farm clear seconds | ~105–111 | 85.65–103.90 | 93.75–103.70 |
| Losses | 45 | 59 | 40 |
| Boss failures | 7 | 10 | 9 |

Run `npx tsx scripts/sim.ts --policy reference --days 7` to reproduce the measurement. The fill multiplier stays at 5.6 (6.25 earned 4,034,547 gold and 5 earned 3,070,232 under 1.14.0).

The starter party (mw2, wiz, priest) is very sensitive to its own speeds. A first pass with mw2 88, wiz 100 and priest 114 left the reference player stuck on 2-4 for all seven days (335,700 gold). Setting the starters to 90 / 104 / 115 restores the 2-10 clear. Single-seed results swing a lot: on seed 2 the 1.14.1 values earned 3,855,508 gold with 53 losses and 9 boss failures, against 3,996,635, 44 and 12 with role SPD.
