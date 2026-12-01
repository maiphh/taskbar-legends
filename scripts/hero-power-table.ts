import { readFileSync, writeFileSync } from 'node:fs';
import { heroConfig } from '../src/config';
import { blankEquipment, heroStats } from '../src/core/economy';
import { createState } from '../src/core/game';
import type { OwnedHero } from '../src/core/model';
import { powerParts } from '../src/core/power';

const state = createState(1);
const starterWeapon = state.inventory.find(item => item.slot === 'weapon')!;
const base = (id: string): OwnedHero => ({ id, xp: 0, level: 1, stars: 1, equipment: blankEquipment() });
const veteran = { ...base('fw'), level: 25, stars: 6 };
const equipped = { ...veteran, equipment: { ...veteran.equipment, weapon: starterWeapon.id } };
const examples: OwnedHero[] = [
  ...['mw1', 'hk1', 'mh2', 'hu2', 'ew1', 'priest', 'fw', 'mk2'].map(base),
  veteran, equipped, { ...equipped, anointRank: 1 }, { ...equipped, anointRank: 1, skillRank: 4 },
];

const table = [
  '| Hero | Rarity · role | Level | Stars | Anoint | Gear | Tome rank | HP / ATK / DEF | Interval¹ | Power |',
  '| --- | --- | ---: | ---: | ---: | --- | ---: | --- | ---: | ---: |',
  ...examples.map(hero => {
    const { name, role, rarity } = heroConfig(hero.id);
    const stats = heroStats(state, hero), power = powerParts(hero, stats);
    const gear = hero.equipment.weapon ? `Starter weapon (+${starterWeapon.stats.atk} ATK)` : '—';
    return '| ' + [name.split(' (')[0], `${rarity} · ${role}`, hero.level, hero.stars, hero.anointRank ?? 0, gear,
      hero.skillRank ?? 0, `${stats.maxHp} / ${stats.atk} / ${stats.def}`, stats.attackTicks, power.total].join(' | ') + ' |';
  }),
  '', '¹ Attack interval in simulation ticks.',
].join('\n');

const notes = '.grok-run/heroes/item-1/';
writeFileSync(notes + 'power-table.md', '# Hero Power samples\n\n' + table + '\n');
for (const path of ['docs/heroes.md', notes + 'pr-notes.md']) {
  const content = readFileSync(path, 'utf8');
  const anchor = '<!-- hero-power-samples -->', end = '<!-- end-hero-power-samples -->';
  const startAt = content.indexOf(anchor), endAt = content.indexOf(end);
  if (startAt === -1 || endAt < startAt) throw new Error(`Missing Power table markers in ${path}`);
  writeFileSync(path, content.slice(0, startAt + anchor.length) + '\n\n' + table + '\n\n' + content.slice(endAt));
}
