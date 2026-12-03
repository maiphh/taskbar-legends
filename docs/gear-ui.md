# Hero gear and enhancement

Gear lives in **Heroes → Items**. Choose one of the three slots—weapon, armor, or charm—to open the item drawer. The drawer shows every item for that slot, including items worn by other heroes. Its header shows the slot count and the shared 50 item bag cap. Items sort by rarity (highest first), level, projected Power for the selected hero, then stable item ID. The portrait badge marks a wearer; a lock icon marks protected gear. The selected card shows its stats, wearer, projected Power change, and actions to equip, remove, enhance, lock, or salvage. Equipping from another hero transfers the item. Locked or equipped items cannot be salvaged. The Heroes Bag page retains chest choice and stash management.

**Use best** chooses the highest displayed Power option in each slot for that hero. It considers free items and the hero’s current items. It never takes an item from another hero. Displayed Power includes SPD and crit. **Unequip all** puts this hero’s three items into the bag. Equipped items already count toward the shared cap, so unequipping does not increase the item count or overflow it. These actions are deterministic core commands. The reference player’s party auto equip policy remains separate.

## Enhancement

Gear reaches +15. Each successful level adds 10% of the rolled stats. Each attempt spends gold. A failed attempt keeps the item and its level; there is no pity, destruction, downgrade, or stat reroll. Targets +1 through +5 always succeed. Later chances are in the table. One attempt advances the guide and daily upgrade progress **only on success**. Auto enhance repeats attempts to +3, +6, +9, +12, or +15 until it reaches the target, cannot afford the next attempt, reaches max level, or hits a 10,000 attempt safety cap. It emits a result with attempts, successes, failures, gold spent, levels, and stop reason. The picker estimates gold using `sum(next attempt cost / success chance)`; actual spend varies.

The attempt cost is `round(95 × 1.06^(dropStage−1) × rarityMultiplier × targetLevel^1.4)`. This table uses **Rare** gear at stage 1 and stage 20 (the reference sim’s chapter 2 frontier). “Expected” is the average gold spent to gain that one level, including failed attempts. Values are rounded for display.

| Target | Success | Stage 1 cost | Stage 1 expected | Stage 20 cost | Stage 20 expected |
| --- | ---: | ---: | ---: | ---: | ---: |
| +1 | 100% | 105 | 105 | 316 | 316 |
| +2 | 100% | 276 | 276 | 834 | 834 |
| +3 | 100% | 487 | 487 | 1,472 | 1,472 |
| +4 | 100% | 728 | 728 | 2,202 | 2,202 |
| +5 | 100% | 995 | 995 | 3,009 | 3,009 |
| +6 | 90% | 1,284 | 1,427 | 3,885 | 4,317 |
| +7 | 85% | 1,593 | 1,874 | 4,820 | 5,671 |
| +8 | 80% | 1,921 | 2,401 | 5,811 | 7,264 |
| +9 | 75% | 2,265 | 3,020 | 6,853 | 9,137 |
| +10 | 70% | 2,625 | 3,750 | 7,942 | 11,346 |
| +11 | 65% | 3,000 | 4,615 | 9,076 | 13,963 |
| +12 | 60% | 3,388 | 5,647 | 10,251 | 17,085 |
| +13 | 56% | 3,790 | 6,768 | 11,467 | 20,477 |
| +14 | 53% | 4,204 | 7,932 | 12,721 | 24,002 |
| +15 | 50% | 4,631 | 9,262 | 14,011 | 28,022 |

Enhancement has a saved RNG stream seeded from the account seed with XOR `0x91e10da5`. It does not advance the combat, drop, recruit, or offline streams. The same seed and action sequence produce the same results in game and headless simulation.

## Saves and balance

The save format remains v2. Loading an older save adds the enhancement RNG field. The old +0 to +10 item level maps **identically** to the new level; `mainPerLevel` remains 0.1, so existing main stats do not fall. Rolled stats and `spent` are kept. The old Gear tab/deep link opens Heroes → Items. UI tab choice is not part of the save format.

| Seven day reference, seed 1 | Before (1.14.1) | After (1.15.0) |
| --- | ---: | ---: |
| Gold earned | 3,542,304 | 3,537,443 |
| Losses | 40 | 32 |
| Boss failures | 9 | 8 |

No sets, runes, substat rolls, or new art were added.
