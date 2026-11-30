## Seven-day fresh-account economy

| Seed 1, seven days | Gold earned | Gold spent | Gold left | Share spent | Single-pool tickets | Normal earned | Elite earned |
|---|---:|---:|---:|---:|---:|---:|---:|
| Item 4, Shard Altar | 15,075,724 | 12,163,451 | 2,912,273 | 80.7% | 80 | — | — |
| Quests and split tickets | 12,644,580 | 11,906,935 | 737,645 | 94.2% | — | 90 | 13 |

Quest claims supplied **1,450 gold, 18 Normal tickets, 13 Elite tickets and 25 shards**. Other sources supplied 72 Normal tickets. The account earned 2,431,144 less gold and spent 256,516 less than in item 4. The split-ticket account first cleared hall floor 8 on day three. Item 4 reached it on day two. The accounts settled 5,139 and 6,017 online hall clears respectively. Only 0.011% of this week’s gold came directly from quests.

Run `npx tsx scripts/endgame-econ.ts --fresh`. Both rows start at seed 1 with six open hours a day and six capped eight-hour offline returns. After the campaign, the policy alternates halls up to floor 8 and trains the party whenever affordable. Earned tickets exclude the six starting tickets. The item-4 ticket count comes from replaying its original policy and tallying tickets spent plus the change in the wallet.

At the end of day one the player skips any remaining guide steps. At each day’s close they claim every ready reward, spend available tickets, and check the journal again for quests completed by those pulls or upgrades. The short Vitest replay checks both ticket totals and the quest-only payouts.
