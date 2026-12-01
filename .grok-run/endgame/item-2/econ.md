# Star-up and Anoint economy

Seed 1 reached Anoint III on all three deployed heroes on day 6 from a fresh account. The party paid 7,050,000 gold for the nine ranks. Total spending absorbed 77.1% of earnings across the week.

| Seven-day run | Gold earned | Gold spent | Gold left |
|---|---:|---:|---:|
| Historical fresh account, `sim-ref-7d.json` | 9,256,100 | 114,294 | 9,141,806 |
| Item 1 fresh account, halls and gear | 14,690,648 | 300,147 | 14,390,501 |
| Item 2 fresh account | 15,077,774 | 11,623,851 | 3,453,923 |
| Item 1 post-campaign start | 17,892,546 | 272,451 | 17,620,095 |
| Item 2 post-campaign start | 17,892,546 | 10,608,651 | 7,283,895 |

| Item 2 spending | Fresh | Post-campaign |
|---|---:|---:|
| Equipped gear | 299,151 | 272,451 |
| Banked stars | 7,500 | 0 |
| Food-path stars | 516,000 | 0 |
| Acolyte merges | 3,751,200 | 3,286,200 |
| Anoint | 7,050,000 | 7,050,000 |

The controlled account began with the campaign complete, level-35 6★ starters, empty materials, empty hall ladders and zero gold. It earned exactly the item 1 income and spent an additional 10,336,200 gold. Building its 75 required 6★ Acolytes accounts for all costs above the Anoint fees and gear. The historical fresh account used an earlier combat balance. The adjacent item 1 runs provide a comparison under the same hall tuning.

| End of day | Fresh party ranks | Post-campaign party ranks |
|---|---|---|
| 1 | 0 / 0 / 0 | I / I / 0 |
| 2 | 0 / 0 / 0 | II / II / I |
| 3 | II / I / 0 | III / II / II |
| 4 | II / II / II | III / III / II |
| 5 | III / II / II | III / III / III |
| 6–7 | III / III / III | III / III / III |

Run `npx tsx scripts/endgame-econ.ts --fresh` and `npx tsx scripts/endgame-econ.ts`. Both play six open hours per day with six capped eight-hour offline returns. The reference policy recruits, chooses gear, assigns the party and buys affordable equipped upgrades. After campaign completion it alternates Embers on odd days and Hexes on even days, climbing to floor 8. At settlements and offline returns, it prioritizes the lowest party ranks, claims affordable banked stars and chooses matching Acolytes or eligible spare heroes for food-path stars. It crafts missing ingredients from lower-star Acolytes before paying for an available rank. Hall material odds and the saved RNG stream come from item 1.
