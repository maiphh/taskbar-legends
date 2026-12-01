import { CONFIG, type Rarity } from '../config';
import type { HeroSort } from '../core/model';

export const heroTabs = ['items', 'skills', 'stats'] as const;
export type HeroTab = typeof heroTabs[number];

export function adjacentTab(tab: HeroTab, key: string): HeroTab {
  const index = heroTabs.indexOf(tab);
  if (key === 'Home') return heroTabs[0];
  if (key === 'End') return heroTabs[2];
  const step = key === 'ArrowRight' ? 1 : -1;
  return heroTabs[(index + step + heroTabs.length) % heroTabs.length]!;
}

interface RosterEntry { id: string; name: string; rarity: Rarity; level: number; power: number }
export function sortedHeroes<T extends RosterEntry>(entries: T[], party: string[], sort: HeroSort): T[] {
  const position = (id: string) => party.includes(id) ? party.indexOf(id) : party.length;
  return [...entries].sort((a, b) => {
    const primary = sort === 'formation' ? position(a.id) - position(b.id)
      : sort === 'level' ? b.level - a.level : CONFIG.rarity.order.indexOf(b.rarity) - CONFIG.rarity.order.indexOf(a.rarity);
    return primary || b.power - a.power || a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en');
  });
}

export function selectedEntry<T extends { id: string }>(entries: T[], selected: string) {
  return entries.find(hero => hero.id === selected) ?? entries[0];
}
