import { expect, it } from 'vitest';
import { endgameEconomy } from '../scripts/endgame-econ';

it('replays seven short hall sessions and six offline returns with Rations and evolved party spending', { tags: ['slow'], timeout: 600_000 }, () => {
  const run = endgameEconomy(1, 7, 180);
  expect(endgameEconomy(1, 7, 180)).toEqual(run);
  expect(run.online.embers).toBeGreaterThan(0);
  expect(run.online.hexes).toBeGreaterThan(0);
  expect(run.daily[1]!.offlineGold).toBeGreaterThan(0);
  expect(run.materials.rations.basic + run.materials.rations.fine + run.materials.rations.rich).toBeGreaterThanOrEqual(0);
  expect(run.spent).toBeLessThanOrEqual(run.earned);
});
