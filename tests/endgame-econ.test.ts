import { expect, it } from 'vitest';
import { endgameEconomy } from '../scripts/endgame-econ';

it('replays a short spend-when-affordable run across seven short hall sessions and six offline returns', () => {
  const run = endgameEconomy(1, 7, 180);
  expect(endgameEconomy(1, 7, 180)).toEqual(run);
  expect(run.daily[0]!.anointSpent).toBe(0);
  expect(run.daily[1]!.anointSpent).toBe(500_000);
  expect(run.spending.skills).toBe(594_000);
  // Ready opening skills change the seeded reward stream and the resulting altar purchases.
  expect(run.altar).toMatchObject({ releases: 7, shardsReleased: 145, shardsSpent: 170, bought: { acolyte3: 3, acolyte4: 1 }, shardsLeft: 10 });
  expect(run.spending.purchases).toBe(14_000);
  expect(run.tomesSpent).toBe(12);
  expect(run.trainees.map(hero => hero.rank)).toEqual([4, 4, 4]);
  expect(run.questRewards).toEqual({ gold: 1500, normal: 9, elite: 12, shards: 35 });
  expect(run.ticketsEarned).toEqual({ normal: 9, elite: 12 });
  expect(run.spending.merge).toBeGreaterThan(0);
  expect(run.daily[1]!.party.map(hero => hero.rank)).toEqual([1, 1, 0]);
  expect(run.spent).toBeGreaterThan(run.spending.anoint + run.spending.merge + run.spending.skills);
  expect(run.spent).toBeLessThan(run.earned);
  expect(run.online.embers).toBeGreaterThan(0);
  expect(run.online.hexes).toBeGreaterThan(0);
  expect(run.daily[1]!.offlineGold).toBeGreaterThan(0);
});
