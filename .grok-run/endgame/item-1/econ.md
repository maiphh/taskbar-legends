# Reliquary Halls economy · seed 1

| Seven-day run | Gold earned | Gold spent | Gold left |
|---|---:|---:|---:|
| Historical fresh account, sim-ref-7d.json | 9,256,100 | 114,294 | 9,141,806 |
| Current fresh account with hall farming | 14,690,648 | 300,147 | 14,390,501 |
| Controlled post-campaign start | 17,892,546 | 272,451 | 17,620,095 |

Run `npx tsx scripts/endgame-econ.ts --fresh` for the fresh-account comparison and `npx tsx scripts/endgame-econ.ts` for the controlled week. Both use six open hours each day and credit eight hours on each of six overnight returns. The reference policy recruits with available tickets, chooses gear, equips the party, and buys equipped upgrades as soon as affordable. After campaign completion it alternates Embers on odd days and Hexes on even days, climbing by actual clears until floor 8. Each night pays against the previous day's target.

The fresh account reached 2-10 on day 2. The historical account reached it on day 6 under an earlier combat balance. The table compares playthroughs across those balances. Gear upgrades account for all spending in item 1.

The controlled account starts with the campaign complete, both ladders empty, zero gold, and level-35, 6★ starters. Its measured 7,196 online clears averaged 21.0 seconds per clear across the 42 open hours. Floor 8 paid 1,160 gold per clear, about 198,857 per hour at a 21-second cycle. The six overnight returns added 8,228 whole clears and 9,545,142 gold.

| Online drop | Count / eligible clears | Observed rate | Floor 8 configured rate |
|---|---:|---:|---:|
| 2★ Acolyte | 586 / 4,112 Embers | 14.25% | 15% |
| 3★ Acolyte | 934 / 4,112 Embers | 22.71% | 24% |
| 4★ Acolyte | 354 / 4,112 Embers | 8.61% | 8.3% |
| 5★ Acolyte | 45 / 4,112 Embers | 1.09% | 1% |
| Skill Tome | 352 / 3,084 Hexes | 11.41% | 12% |
| Ticket | 36 / 7,196 hall clears | 0.50% | 0.5% |

Observed counts include the initial climb. Three 1★ Acolytes dropped on lower floors. Including offline credit, the controlled week ended with 3 / 1,203 / 1,921 / 695 / 86 / 0 Acolytes from 1★ through 6★, and 845 Skill Tomes.
