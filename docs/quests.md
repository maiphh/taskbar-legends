# Quests and summon tickets

Balance 1.10.0 adds a quest journal to the management panel. A gold dot on **Quests** and on each journal group marks rewards ready to collect. Select **Claim** beside a reward to put it into the wallet. Progress, claims, ticket balances and summon counters survive a reload.

## Recruit

| Ticket | Common | Rare | Epic | Legendary |
|---|---:|---:|---:|---:|
| Normal | 52.08% | 34.38% | 13.54% | 0% |
| Elite | 30% | 30% | 24% | 16% |

These are base odds, before guarantees. Normal retains the former Common, Rare and Epic weights in the ratio 50:33:13. Elite has four times the former 4% Legendary rate. Both pools choose uniformly within the rolled rarity on an ordinary pull. Each pull costs one ticket of the selected type. A batch of ten requires confirmation and resolves as ten consecutive pulls.

- **First Elite Legendary.** If the first nine Elite pulls miss, the tenth gives a Legendary. Any earlier Elite Legendary fulfills the guarantee. Single pulls and batches share the same saved counter. Normal pulls never advance it.
- **Continuing pity.** Each pool tracks its own Epic-or-better drought. On the 30th pull after 29 misses, Normal gives an Epic and Elite rolls 60% Epic / 40% Legendary unless Legendary pity is due. With the standard recruit-pity rule enabled, Elite guarantees Legendary within 60 pulls. Both pools prefer a new eligible hero after 19 consecutive duplicates while one remains. If the rarity guarantee takes precedence, the new-hero guarantee carries forward on a duplicate.
- **Copies.** A duplicate of a hero below E6 grants one of that hero's Stones (the result reads +1 Priest Stone, and the same way for every other hero). At E6, the copy grants that rarity's shards. See [Level Up and Evolve](progression.md).
- **Ticket sources.** Starter, campaign, hall, offline and Shard Altar tickets are Normal. Elite tickets come from graduation and the milestones below. Elite rolls use their own seeded stream, which is saved after each pull.

## Quest rewards

| Newbie step, in order | Claimable reward |
|---|---|
| Clear a campaign battle | 100 gold, 2 Basic Rations |
| Set formation or apply a preset | 100 gold |
| Summon once | 1 Normal |
| Equip or transfer gear | 150 gold, 3 Basic Rations |
| Open Quests | 100 gold |
| Claim a quest reward | 5 shards |
| Level Up a hero with Rations | 1 Normal |
| Open Evolve (or evolve a hero) | 300 gold |
| Finish the walkthrough | 10 Elite |

The walkthrough and the next-goal banner are described in [First ten minutes](first-ten-minutes.md).

Battles start automatically, so the guide advances on a settled campaign clear. **Skip step** moves to the next hint. **Skip tutorial** finishes the chain. Completed steps keep their rewards, skipped steps forfeit their individual rewards, and both paths unlock graduation. Existing accounts enter with the guide skipped, all old tickets in the Normal wallet, the graduation reward ready, and zero Elite pulls. They can claim graduation once.

| Daily task | Claimable reward |
|---|---|
| Clear 3 campaign stages, including repeats | 1 Normal |
| Clear 1 hall floor | 5 shards |
| Upgrade 1 item | 200 gold |
| Summon once from either pool | 1 Normal |

Daily battle tasks count clears during open play. Progress and unclaimed daily rewards expire at 00:00 UTC, the Shard Altar shop boundary. Walkthrough and milestone rewards stay available.

| One-time milestone | Claimable reward |
|---|---|
| Clear chapter 1 (stage 1-10) | 3 Normal and 500 gold |
| Complete the campaign (stage 2-10) | 1 Elite |
| Reach E2 | 1 Elite |
| Reach E6 | 2 Normal |
| Clear floor 5 in either hall | 2 Normal |
| Make 50 total pulls across both pools | 1 Elite |

Reward amounts and targets live in `src/design-config.json` under `quests`. Elite odds and the beginner guarantee live under `eliteRecruit`.

## Seven-day fresh-account economy

The table below is the historical measurement from the retired star and Anoint economy. It is not the 1.17.0 reference sim. Current gold figures are in [Level Up and Evolve](progression.md).

| Seed 1, seven days | Gold earned | Gold spent | Gold left | Share spent | Single-pool tickets | Normal earned | Elite earned |
|---|---:|---:|---:|---:|---:|---:|---:|
| Item 4, Shard Altar | 15,075,724 | 12,163,451 | 2,912,273 | 80.7% | 80 | — | — |
| Quests and split tickets | 12,644,580 | 11,906,935 | 737,645 | 94.2% | — | 90 | 13 |

Quest claims supplied **1,450 gold, 18 Normal tickets, 13 Elite tickets and 25 shards**. Other sources supplied 72 Normal tickets. The account earned 2,431,144 less gold and spent 256,516 less than in item 4. The split-ticket account first cleared hall floor 8 on day three. Item 4 reached it on day two. The accounts settled 5,139 and 6,017 online hall clears respectively. Only 0.011% of this week’s gold came directly from quests.

Run `npx tsx scripts/endgame-econ.ts --fresh`. Both rows start at seed 1 with six open hours a day and six capped eight-hour offline returns. After the campaign, the policy alternates halls up to floor 8 and trains the party whenever affordable. Earned tickets exclude the six starting tickets. The item-4 ticket count comes from replaying its original policy and tallying tickets spent plus the change in the wallet.

At the end of day one the player skips any remaining guide steps. At each day’s close they claim every ready reward, spend available tickets, and check the journal again for quests completed by those pulls or upgrades. The short Vitest replay checks both ticket totals and the quest-only payouts.
