import { heroConfig } from './config';

/** compactMenu.shortName: drop a leading 'Medieval ' and 'Martial Hero' → 'Martial'. */
export function shortHeroName(heroId: string): string {
  return heroConfig(heroId).name.replace(' (recolored Wizard)', '').replace(/\s*\([^)]*\)/g, '').trim().replace(/^Medieval /, '').replace(/^Martial Hero\b/, 'Martial');
}

/** User-facing stone, e.g. "Priest Stone" or "Warrior 2 Stone". */
export function heroStoneName(heroId: string): string {
  return `${shortHeroName(heroId)} Stone`;
}

/** Counted label. One stone stays singular: "1 Priest Stone", "2 Priest Stones". */
export function heroStoneCount(heroId: string, count: number): string {
  const name = shortHeroName(heroId);
  return `${count.toLocaleString('en-US')} ${name} Stone${count === 1 ? '' : 's'}`;
}

/** Disabled-evolve reason. "Need a Priest Stone." / "Need an Evil Wizard 1 Stone." */
export function heroStoneNeed(heroId: string): string {
  const name = heroStoneName(heroId);
  return `Need ${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}.`;
}
