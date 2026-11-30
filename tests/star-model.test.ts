import { expect, it } from 'vitest';
import { createState } from '../src/core/game';
import { riteReason } from '../src/core/hero-progression';
import { rankName, starRequest } from '../src/management/star-model';

it('quotes Acolytes by default and replaces only explicitly picked food', () => {
  const state = createState(17);
  const hero = state.roster.find(h => h.id === 'mw2')!;
  hero.stars = 5;
  expect(starRequest(hero, null, [])).toMatchObject({ rite: 'food', step: 5, acolytes: 5, heroFood: [] });
  const picked = ['hu1'];
  const quote = starRequest(hero, null, picked);
  picked.pop();
  expect(quote).toMatchObject({ heroId: hero.id, acolytes: 4, heroFood: ['hu1'] });
  expect(starRequest(hero, 2, ['wiz'])).toEqual({ type: 'heroRite', rite: 'merge', step: 2, acolytes: 1, heroFood: ['wiz'] });
});

it('shows banked, affordable, insufficient, and completed states from the same authority rules', () => {
  const state = createState(17);
  const hero = state.roster[0]!;
  hero.stars = 5; hero.pendingStars = 1;
  expect(starRequest(hero, null, ['hu1'])).toMatchObject({ rite: 'copy', heroFood: [], acolytes: 0 });
  state.gold = 59999;
  expect(riteReason(state, [], starRequest(hero, null, []))).toContain('1 more gold');
  state.gold++;
  expect(riteReason(state, [], starRequest(hero, null, []))).toBeUndefined();
  hero.stars = 6; hero.pendingStars = 0; hero.anointRank = 2;
  expect(rankName(hero.anointRank)).toBe('II');
  const anoint = starRequest(hero, null, ['hu1']);
  expect(anoint).toMatchObject({ rite: 'anoint', step: 3, acolytes: 12, heroFood: [] });
  expect(riteReason(state, [], anoint)).toContain('12 Acolytes at 6★');
  hero.anointRank++;
  expect(riteReason(state, [], starRequest(hero, null, []))).toContain('No further steps');
});
