import { expect, it } from 'vitest';
import { CONFIG, heroConfig } from '../src/config';
import { createState } from '../src/core/game';
import { blankEquipment } from '../src/core/economy';
import { xpToNext } from '../src/core/hero-progression';
import { emptyRunes } from '../src/core/model';
import { e2AnchorText, heroRankLabel, heroStoneCount, heroStoneIcon, pullRewardText, renderEvolve, renderEvolveConfirm, renderLevelUp, statPercent, type ProgressionIcons } from '../src/management/progression-view';

const icons: ProgressionIcons = {
  basic: '/ui/icon-ration-basic.png', fine: '/ui/icon-ration-fine.png', rich: '/ui/icon-ration-rich.png',
  stone: '/ui/icon-stone.png', gold: '/ui/icon-gold.png',
};

function hero(id: string, level: number, evolve: number, stones = 0, xp = 0) {
  const state = createState(1, { starterGear: false });
  if (!state.roster.some(entry => entry.id === id)) state.roster.push({ id, level: 1, xp: 0, evolve: 0, stones: 0, equipment: blankEquipment(), runes: emptyRunes() });
  const owned = state.roster.find(entry => entry.id === id)!;
  owned.level = level; owned.xp = xp; owned.evolve = evolve; owned.stones = stones;
  state.materials.rations = { basic: 6, fine: 2, rich: 1 };
  state.gold = 500_000;
  return { state, owned };
}

it('labels a hero by level and evolve rank', () => {
  expect(heroRankLabel(32, 2)).toBe('Lv 32 · E2');
  expect(statPercent(1)).toBe(8);
  expect(statPercent(2)).toBe(16);
  expect(statPercent(3)).toBe(32);
  expect(statPercent(4)).toBe(40);
  expect(statPercent(5)).toBe(60);
  expect(statPercent(6)).toBe(84);
  expect(e2AnchorText('wiz')).toBe('+20% Fireball potency');
});

it('names a hero Stone, pluralizes it, and badges the gem with that hero', () => {
  expect(heroStoneCount('wiz', 1)).toBe('1 Wizard Stone');
  expect(heroStoneCount('priest', 1)).toBe('1 Priest Stone');
  expect(heroStoneCount('priest', 2)).toBe('2 Priest Stones');
  expect(heroStoneCount('mh1', 1)).toBe('1 Martial 1 Stone');
  expect(heroStoneCount('mw2', 3)).toBe('3 Warrior 2 Stones');
  expect(pullRewardText('stone', 'rare', 'priest')).toBe('+1 Priest Stone');
  expect(pullRewardText('copy', 'common', 'priest')).toBe('+1 Priest Stone');
  expect(pullRewardText(undefined, 'epic', 'wiz')).toBe('+1 Wizard Stone');
  expect(pullRewardText('shards', 'legendary', 'mk2')).toBe(`+${CONFIG.shardAltar.releaseShards.legendary} shards`);
  const icon = heroStoneIcon('priest', '/ui/icon-stone.png', '<img class="px-portrait" alt="" src="face">');
  expect(icon).toContain('alt="Priest Stone"');
  expect(icon).toContain('class="hero-stone"');
  expect(icon).toContain('class="hero-stone-face"');
  expect(icon).toContain('src="face"');
});

it('renders ration pills, the XP bar, and a capped level', () => {
  const { state, owned } = hero('wiz', 32, 3, 2, xpToNext(32) - 100);
  const html = renderLevelUp(state, owned, icons);
  expect(html).toContain('class="level-figure"');
  expect(html).toContain('<b>32</b>');
  expect(html).toContain('role="progressbar"');
  expect(html).toContain(`${(xpToNext(32) - 100).toLocaleString('en-US')} /`);
  expect(html).toContain('Basic');
  expect(html).toContain('Fine');
  expect(html).toContain('Rich');
  expect(html).toContain('+4,000 XP');
  expect(html).toContain('+20,000 XP');
  expect(html).toContain('+80,000 XP');
  expect(html).toContain('icon-ration-basic.png');
  expect(html).toContain('Battle XP still applies.');
  expect(html).toContain('To next level');
  expect(html).toContain('To cap');
  expect(html).toMatch(/Uses \d+ Basic/);
  expect(html).not.toMatch(/data-control="feed-basic"[^>]*disabled/);

  state.materials.rations.basic = 0;
  const empty = renderLevelUp(state, owned, icons);
  expect(empty).toContain('None owned.');
  expect(empty).toMatch(/data-control="feed-basic"[^>]*disabled/);

  owned.level = 50; owned.xp = 0;
  const capped = renderLevelUp(state, owned, icons);
  expect(capped).toContain('is-capped');
  expect(capped).toContain('Level cap reached. Rations are not spent.');
  expect(capped).toMatch(/data-control="feed-fine"[^>]*disabled/);
  expect(capped).toMatch(/data-control="feed-next"[^>]*disabled/);
  expect(capped).toMatch(/data-control="feed-cap"[^>]*disabled/);
  expect(capped).not.toContain('None owned.');
});

it('draws the E0–E6 track with larger E2 and E4 anchors', () => {
  const { state, owned } = hero('wiz', 32, 3, 2);
  const html = renderEvolve(state, owned, icons);
  expect(html).toContain('aria-label="Evolution ranks"');
  for (let rank = 0; rank <= 6; rank++) expect(html).toContain(`<b>E${rank}</b>`);
  expect(html).toContain('aria-current="step"');
  expect(html).toContain('is-current');
  expect(html).toContain('is-anchor');
  expect(html).toContain('+20% Fireball potency');
  expect(html).toContain(heroConfig('wiz').evolveE4.text);
  expect(html).toContain('+8% stats');
  expect(html).toContain('+32% stats');
  expect(html).toContain('+84% stats');
  expect(html).toContain('2 Wizard Stones');
  expect(html).toContain('alt="Wizard Stone"');
  expect(html).toContain('Evolve');
  expect(html).not.toContain('Essence');
  expect(html).toContain('Next rank pays 1 Wizard Stone.');
  expect(html).not.toMatch(/data-control="evolve-stone"[^>]*disabled/);

  const epic = hero('fw', 10, 1, 0);
  const epicHtml = renderEvolve(epic.state, epic.owned, icons);
  expect(epicHtml).toContain('Need a Fantasy Warrior Stone.');
  expect(epicHtml).toMatch(/data-control="evolve-stone"[^>]*disabled/);

  const common = hero('priest', 4, 0, 0);
  expect(renderEvolve(common.state, common.owned, icons)).toContain('Need a Priest Stone.');

  owned.evolve = 6;
  const done = renderEvolve(state, owned, icons);
  expect(done).toContain(`Extra copies become ${CONFIG.shardAltar.releaseShards.common} common shards.`);
  expect(done).not.toContain('>Evolve<');
  const legendary = hero('mk2', 20, 6, 1);
  expect(renderEvolve(legendary.state, legendary.owned, icons)).toContain(`Extra copies become ${CONFIG.shardAltar.releaseShards.legendary} legendary shards.`);
});

it('confirms an evolve with stats and anchor text only at E2 and E4', () => {
  const early = hero('wiz', 12, 1, 1);
  const e2 = renderEvolveConfirm(early.state, early.owned, icons);
  expect(e2).toContain('role="dialog"');
  expect(e2).toContain('aria-modal="true"');
  expect(e2).toContain('E1 → E2');
  expect(e2).toContain('1 Wizard Stone');
  expect(e2).toContain('alt="Wizard Stone"');
  expect(e2).toContain('class="evolve-anchor"');
  expect(e2).toContain('+20% Fireball potency');
  expect(e2).toContain('<dt>HP</dt>');
  expect(e2).toContain('<dt>ATK</dt>');
  expect(e2).toContain('<dt>DEF</dt>');
  expect(e2).toContain('→');
  expect(e2).toContain('data-control="evolve-cancel"');
  expect(e2).toContain('data-control="evolve-pay"');

  const mid = hero('wiz', 32, 3, 2);
  const e4 = renderEvolveConfirm(mid.state, mid.owned, icons);
  expect(e4).toContain('E3 → E4');
  expect(e4).toContain(heroConfig('wiz').evolveE4.text);
  expect(e4).toContain('class="evolve-anchor"');

  const plain = hero('wiz', 8, 0, 1);
  const e1 = renderEvolveConfirm(plain.state, plain.owned, icons);
  expect(e1).not.toContain('evolve-anchor');

  plain.state.gold = 0;
  const broke = renderEvolveConfirm(plain.state, plain.owned, icons);
  expect(broke).toContain('more gold');
  expect(broke).toMatch(/data-control="evolve-pay"[^>]*disabled/);
  expect(broke).not.toContain('Essence');
});
