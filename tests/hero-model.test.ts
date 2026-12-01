import { expect, it } from 'vitest';
import { adjacentTab, selectedEntry, sortedHeroes } from '../src/management/hero-model';

it('orders formation slots, rarity and level with Power then displayed name breaking ties', () => {
  const roster = [
    { id: 'a', name: 'Zulu', rarity: 'common', level: 5, power: 60 },
    { id: 'b', name: 'Beta', rarity: 'common', level: 5, power: 60 },
    { id: 'c', name: 'Cee', rarity: 'epic', level: 2, power: 80 },
    { id: 'd', name: 'Dee', rarity: 'common', level: 5, power: 20 },
    { id: 'e', name: 'Eee', rarity: 'legendary', level: 1, power: 90 },
    { id: 'f', name: 'Fee', rarity: 'rare', level: 3, power: 70 },
  ] as const;
  const sort = (order: 'formation' | 'rarity' | 'level') => sortedHeroes([...roster], ['d', 'f', 'c'], order);
  expect(sort('formation').map(h => h.id).join('')).toBe('dfceba');
  expect(sort('rarity').map(h => h.id).join('')).toBe('ecfbad');
  expect(sort('level').map(h => h.id).join('')).toBe('badfce');
  expect(selectedEntry(sort('rarity'), 'removed')?.id).toBe('e');
  expect(selectedEntry(sort('formation'), 'b')?.id).toBe('b');
  expect(selectedEntry([], '')).toBeUndefined();
});
it('moves between Items, Skills and Stats using the tablist keys', () => {
  expect(adjacentTab('items', 'ArrowRight')).toBe('skills');
  expect(adjacentTab('items', 'ArrowLeft')).toBe('stats');
  expect(adjacentTab('skills', 'End')).toBe('stats');
  expect(adjacentTab('skills', 'Home')).toBe('items');
});
