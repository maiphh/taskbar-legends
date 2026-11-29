import { expect, it } from 'vitest';
import { endgameEconomy } from '../scripts/endgame-econ';

it('replays a short spend-when-affordable run across two hall sessions and an offline return', () => {
  const run = endgameEconomy(1, 2, 180);
  expect(endgameEconomy(1, 2, 180)).toEqual(run);
  expect(run.spent).toBeGreaterThan(0);
  expect(run.spent).toBeLessThan(run.earned);
  expect(run.online.embers).toBeGreaterThan(0);
  expect(run.online.hexes).toBeGreaterThan(0);
  expect(run.daily[1]!.offlineGold).toBeGreaterThan(0);
});
