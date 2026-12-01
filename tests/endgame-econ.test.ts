import { expect, it } from 'vitest';
import { endgameEconomy } from '../scripts/endgame-econ';

it('replays a short spend-when-affordable run across two hall sessions and an offline return', () => {
  const run = endgameEconomy(1, 2, 180);
  expect(endgameEconomy(1, 2, 180)).toEqual(run);
  expect(run.daily[0]!.anointSpent).toBe(0);
  expect(run.spending.anoint).toBe(750_000);
  expect(run.spending.merge).toBeGreaterThan(0);
  expect(run.daily[1]!.party.map(hero => hero.rank)).toEqual([1, 1, 1]);
  expect(run.spent).toBeGreaterThan(run.spending.anoint + run.spending.merge);
  expect(run.spent).toBeLessThan(run.earned);
  expect(run.online.embers).toBeGreaterThan(0);
  expect(run.online.hexes).toBeGreaterThan(0);
  expect(run.daily[1]!.offlineGold).toBeGreaterThan(0);
});
