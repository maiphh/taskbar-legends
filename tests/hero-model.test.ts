import { expect, it } from 'vitest';
import { adjacentTab, isHeroTab, selectedEntry, sortedHeroes } from '../src/management/hero-model';

it('puts formation heroes first in slot order, then everyone by Power with the displayed name breaking ties', () => {
  const roster = [
    { id: 'a', name: 'Zulu', rarity: 'common', level: 5, power: 60 },
    { id: 'b', name: 'Beta', rarity: 'common', level: 5, power: 60 },
    { id: 'c', name: 'Cee', rarity: 'epic', level: 2, power: 80 },
    { id: 'd', name: 'Dee', rarity: 'common', level: 5, power: 20 },
    { id: 'e', name: 'Eee', rarity: 'legendary', level: 1, power: 90 },
    { id: 'f', name: 'Fee', rarity: 'rare', level: 3, power: 70 },
  ] as const;
  const sorted = sortedHeroes([...roster], ['d', 'f', 'c']);
  expect(sorted.map(h => h.id).join('')).toBe('dfceba');
  expect(sortedHeroes([...roster], []).map(h => h.id).join('')).toBe('ecfbad');
  expect(selectedEntry(sorted, 'removed')?.id).toBe('d');
  expect(selectedEntry(sorted, 'b')?.id).toBe('b');
  expect(selectedEntry([], '')).toBeUndefined();
});
it('moves between Items, Runes, Skills and Stats using the tablist keys', () => {
  expect(adjacentTab('items', 'ArrowRight')).toBe('runes');
  expect(adjacentTab('runes', 'ArrowRight')).toBe('skills');
  expect(adjacentTab('skills', 'ArrowRight')).toBe('levelUp');
  expect(adjacentTab('levelUp', 'ArrowRight')).toBe('evolve');
  expect(adjacentTab('evolve', 'ArrowRight')).toBe('stats');
  expect(adjacentTab('items', 'ArrowLeft')).toBe('stats');
  expect(adjacentTab('skills', 'End')).toBe('stats');
  expect(adjacentTab('skills', 'Home')).toBe('items');
  expect(isHeroTab('levelUp')).toBe(true);
  expect(isHeroTab('evolve')).toBe(true);
  expect(isHeroTab('stars')).toBe(false);
});
