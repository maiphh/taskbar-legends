# Skill Tome economy

The seed-1 fresh account spent 12,154,451 of its 15,075,724 gold in seven days (80.6%). Its three selected heroes reached skill rank 4 on day 2, spending 12 Tomes and 594,000 gold. The historical seed-1 reference spent 114,294 of 9,256,100 gold (1.2%). Item 2 gives a closer comparison under the current hall and promotion rules.

| Seed 1, seven days | Gold earned | Gold spent | Gold left |
|---|---:|---:|---:|
| Historical fresh account, `sim-ref-7d.json` | 9,256,100 | 114,294 | 9,141,806 |
| Item 2 fresh account | 15,077,774 | 11,623,851 | 3,453,923 |
| Item 3 fresh account | 15,075,724 | 12,154,451 | 2,921,273 |
| Item 2 post-campaign start | 17,892,546 | 10,608,651 | 7,283,895 |
| Item 3 post-campaign start | 17,889,496 | 11,199,651 | 6,689,845 |

| Item 3 spending | Fresh | Post-campaign |
|---|---:|---:|
| Gear upgrades | 299,151 | 272,451 |
| Banked stars | 7,500 | 0 |
| Food-path stars | 516,000 | 0 |
| Acolyte merges | 3,687,800 | 3,283,200 |
| Anoint | 7,050,000 | 7,050,000 |
| Skill ranks | 594,000 | 594,000 |

Run `npx tsx scripts/endgame-econ.ts --fresh` and `npx tsx scripts/endgame-econ.ts`. Both play six open hours per day with six capped eight-hour offline returns. The controlled account begins with level-35, 6★ starters, zero gold, empty hall ladders and empty materials. Both use the item 2 recruit, gear, star, merge and Anoint policy and alternate farming Embers and Hexes up to floor 8.

At the first settlement after campaign completion, the policy selects the three heroes in formation. After other purchases at each settlement or offline return, it trains one affordable rank per selected hero, starting with the lowest ranks. Both accounts bought all twelve ranks by day 2. The fresh account spent 530,600 more gold than in item 2, with 594,000 paid for skills and 63,400 less paid for merges. Its recorded best hall times for floors 1–8 ranged from 21 to 21.6 seconds.

The short deterministic Vitest run uses the same economy function with three open minutes per day and the default test rules. It checks all twelve skill purchases, the combined spend, online settlements and offline income.
