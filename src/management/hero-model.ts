import type { Rarity } from '../config';

export const heroTabs = ['items', 'runes', 'skills', 'levelUp', 'evolve', 'stats'] as const;
export type HeroTab = typeof heroTabs[number];

export function isHeroTab(value: string): value is HeroTab {
  return (heroTabs as readonly string[]).includes(value);
}

export function adjacentTab(tab: HeroTab, key: string): HeroTab {
  const index = heroTabs.indexOf(tab);
  if (key === 'Home') return heroTabs[0];
  if (key === 'End') return heroTabs[heroTabs.length - 1]!;
  const step = key === 'ArrowRight' ? 1 : -1;
  return heroTabs[(index + step + heroTabs.length) % heroTabs.length]!;
}

interface RosterEntry { id: string; name: string; rarity: Rarity; level: number; power: number }
/** One fixed order: formation heroes first (in slot order), then everyone else by Power, ties by displayed name. */
export function sortedHeroes<T extends RosterEntry>(entries: T[], party: string[]): T[] {
  const position = (id: string) => party.includes(id) ? party.indexOf(id) : party.length;
  return [...entries].sort((a, b) =>
    position(a.id) - position(b.id) || b.power - a.power || a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en'));
}

export function selectedEntry<T extends { id: string }>(entries: T[], selected: string) {
  return entries.find(hero => hero.id === selected) ?? entries[0];
}
