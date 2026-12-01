# Seven days with the Shard Altar

| Seed 1, seven days | Gold earned | Gold spent | Gold left | Share spent |
|---|---:|---:|---:|---:|
| Historical fresh account (`sim-ref-7d.json`) | 9,256,100 | 114,294 | 9,141,806 | 1.2% |
| Item 3 fresh account | 15,075,724 | 12,154,451 | 2,921,273 | 80.6% |
| Full batch, fresh account | 15,075,724 | 12,163,451 | 2,912,273 | 80.7% |
| Full batch, post-campaign start | 17,889,495 | 11,262,651 | 6,626,844 | 63.0% |

The fresh account bought all three Anoint III ranks by day six. Most gold went into Anoint and the merges that supplied its food. The altar added two 3★ Acolytes and one refresh for 9,000 gold. The historical account followed the earlier campaign and gear policy, so the item 3 row isolates the incremental spend under the same hall and training policy.

| Full-batch spending | Fresh account | Post-campaign start |
|---|---:|---:|
| Gear upgrades | 299,151 | 272,451 |
| Banked-copy stars | 7,500 | 0 |
| Food-path stars | 516,000 | 0 |
| Acolyte merges | 3,687,800 | 3,283,200 |
| Anoint | 7,050,000 | 7,050,000 |
| Skill training | 594,000 | 594,000 |
| Altar purchases | 4,000 | 58,000 |
| Altar refreshes | 5,000 | 5,000 |

| Shard flow | Fresh account | Post-campaign start |
|---|---:|---:|
| Bench releases | 4 | 14 |
| Shards from releases | 100 | 290 |
| Shards from fully Anointed copies | 50 | 145 |
| Shards spent | 60 | 430 |
| Shards left | 90 | 5 |

The post-campaign account purchased one 3★ Acolyte, two 4★ Acolytes and two tickets. Both accounts trained three heroes to skill rank 4 for 12 Tomes in total.

## Reproduce the runs

Run `npx tsx scripts/endgame-econ.ts --fresh` for the fresh account and `npx tsx scripts/endgame-econ.ts` for the controlled start. The latter starts after Nyx with level-35, 6★ starters and zero gold, shards and materials. Both use seed 1, six open hours per day and six capped eight-hour offline returns. After campaign completion they alternate Embers and Hexes up to floor 8.

At the end of each post-campaign session the policy visits the altar once. It releases only unprotected, 1★ Common and Rare bench heroes with no banked copies or skill ranks and keeps its three trainees. It buys needed Tomes and Acolytes when affordable, then seeks tickets once training is covered. It pays for at most one refresh per visit if the desired offers are absent and it can afford both the refresh and an item.

The short Vitest run replays seven three-minute sessions with the default test rules. It checks identical results on replay, release payouts, purchases, training, hall drops and offline income.
