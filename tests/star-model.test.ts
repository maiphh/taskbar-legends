import { expect, it } from 'vitest';
import { heroTabs, adjacentTab } from '../src/management/hero-model';

it('exposes Level Up and Evolve beside the existing hero tabs with keyboard navigation', () => {
  expect(heroTabs).toEqual(['items', 'runes', 'skills', 'levelUp', 'evolve', 'stats']);
  expect(adjacentTab('skills', 'ArrowRight')).toBe('levelUp');
  expect(adjacentTab('levelUp', 'ArrowRight')).toBe('evolve');
});
