import { expect, it } from 'vitest';
import { CONFIG, heroConfig } from '../src/config';
import { createState } from '../src/core/game';
import { blankEquipment } from '../src/core/economy';
import { xpToNext } from '../src/core/hero-progression';
import { emptyRunes } from '../src/core/model';
import { diffRuneSubstats, e2AnchorText, heroRankLabel, heroStoneCount, heroStoneIcon, projectRationFeed, pullRewardText, renderEvolve, renderEvolveConfirm, renderLevelUp, statPercent, type ProgressionIcons } from '../src/management/progression-view';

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

it('projects ration feeds accurately for one, next, partial cap, full cap, and already capped heroes', () => {
  // 'one' partial XP (no level up) vs level-up
  const partialOne = hero('wiz', 32, 1, 0, 0);
  partialOne.state.materials.rations = { basic: 1, fine: 0, rich: 0 };
  const pOneNoLv = projectRationFeed(partialOne.state, partialOne.owned, 'one', 'basic');
  expect(pOneNoLv.plan).toEqual({ basic: 1, fine: 0, rich: 0 });
  expect(pOneNoLv.xpGain).toBe(CONFIG.heroProgression.rations.basic);
  expect(pOneNoLv.levelsGained).toBe(0);
  expect(pOneNoLv.afterLevel).toBe(32);
  expect(pOneNoLv.afterXp).toBe(CONFIG.heroProgression.rations.basic);
  expect(pOneNoLv.powerDelta).toBe(0);
  expect(pOneNoLv.reachedCap).toBe(false);

  const levelOne = hero('wiz', 1, 0, 0, 0);
  levelOne.state.materials.rations = { basic: 1, fine: 0, rich: 0 };
  const pOneLv = projectRationFeed(levelOne.state, levelOne.owned, 'one', 'basic');
  expect(pOneLv.levelsGained).toBeGreaterThan(0);
  expect(pOneLv.afterLevel).toBeGreaterThan(1);
  expect(pOneLv.powerDelta).toBeGreaterThan(0);
  expect(pOneLv.afterStats.maxHp).toBeGreaterThan(pOneLv.beforeStats.maxHp);

  // 'next' multi-ration exact plan and stat/Power delta
  const multiNext = hero('wiz', 20, 1, 0, 0);
  multiNext.state.materials.rations = { basic: 10, fine: 5, rich: 2 };
  const pNext = projectRationFeed(multiNext.state, multiNext.owned, 'next');
  expect(pNext.levelsGained).toBeGreaterThanOrEqual(1);
  expect(pNext.afterLevel).toBe(20 + pNext.levelsGained);
  expect(pNext.xpGain).toBeGreaterThanOrEqual(xpToNext(20));
  expect(pNext.powerDelta).toBeGreaterThan(0);
  expect(pNext.afterStats.atk).toBeGreaterThan(pNext.beforeStats.atk);

  // 'cap' when rations reach level cap
  const reachCap = hero('wiz', 48, 2, 0, 0);
  reachCap.state.materials.rations = { basic: 10, fine: 10, rich: 20 };
  const pCapFull = projectRationFeed(reachCap.state, reachCap.owned, 'cap');
  expect(pCapFull.reachedCap).toBe(true);
  expect(pCapFull.afterLevel).toBe(CONFIG.growth.levelCap);
  expect(pCapFull.afterXp).toBe(0);
  expect(pCapFull.levelsGained).toBe(CONFIG.growth.levelCap - 48);
  expect(pCapFull.powerDelta).toBeGreaterThan(0);

  // 'cap' when rations run out partway (multi-level gain with remaining partial XP)
  const midCap = hero('wiz', 8, 1, 0, 0);
  midCap.state.materials.rations = { basic: 6, fine: 2, rich: 1 };
  const pCapMid = projectRationFeed(midCap.state, midCap.owned, 'cap');
  expect(pCapMid.reachedCap).toBe(false);
  expect(pCapMid.levelsGained).toBeGreaterThan(1);
  expect(pCapMid.afterLevel).toBeLessThan(CONFIG.growth.levelCap);
  expect(pCapMid.afterXp).toBeGreaterThan(0);
  expect(pCapMid.powerDelta).toBeGreaterThan(0);

  // 'cap' when rations are insufficient for even 1 level (partial XP only)
  const lowCap = hero('wiz', 35, 1, 0, 0);
  lowCap.state.materials.rations = { basic: 1, fine: 0, rich: 0 };
  const pCapPartial = projectRationFeed(lowCap.state, lowCap.owned, 'cap');
  expect(pCapPartial.levelsGained).toBe(0);
  expect(pCapPartial.xpGain).toBe(CONFIG.heroProgression.rations.basic);
  expect(pCapPartial.afterLevel).toBe(35);
  expect(pCapPartial.afterXp).toBe(CONFIG.heroProgression.rations.basic);
  expect(pCapPartial.powerDelta).toBe(0);
  expect(pCapPartial.reachedCap).toBe(false);

  // Hero already at level cap
  const alreadyCapped = hero('wiz', CONFIG.growth.levelCap, 2, 0, 0);
  const pAlready = projectRationFeed(alreadyCapped.state, alreadyCapped.owned, 'cap');
  expect(pAlready.xpGain).toBe(0);
  expect(pAlready.plan).toEqual({ basic: 0, fine: 0, rich: 0 });
  expect(pAlready.levelsGained).toBe(0);
  expect(pAlready.powerDelta).toBe(0);
  expect(pAlready.reachedCap).toBe(true);
});

it('renders To cap previews, partial-XP honesty, omitted previews when capped, and inline feedback banners', () => {
  // Multi-level To cap preview + To next preview + feedback banner
  const { state, owned } = hero('wiz', 12, 1, 0, 0);
  state.materials.rations = { basic: 6, fine: 2, rich: 1 };
  const capProj = projectRationFeed(state, owned, 'cap');
  const html = renderLevelUp(state, owned, icons, { kind: 'feed', text: 'Lv 11 → 12 · +42 Power (+18 HP, +4 ATK, +2 DEF)', tone: 'gain' });
  expect(html).toContain('class="level-previews"');
  expect(html).toContain('<b>To next:</b>');
  expect(html).toContain('<b>To cap:</b>');
  expect(html).toContain(`Lv 12 → ${capProj.afterLevel}`);
  expect(html).toContain(`+${capProj.powerDelta.toLocaleString('en-US')} Power`);
  expect(html).toContain('Uses 6 Basic, 2 Fine, 1 Rich.');
  expect(html).toContain('class="progression-feedback" data-tone="gain" role="status"');
  expect(html).toContain('Lv 11 → 12 · +42 Power (+18 HP, +4 ATK, +2 DEF)');

  // Partial-XP-only To cap honestly reports stays Lv L without claiming a level-up
  const partial = hero('wiz', 35, 1, 0, 0);
  partial.state.materials.rations = { basic: 1, fine: 0, rich: 0 };
  const partialHtml = renderLevelUp(partial.state, partial.owned, icons, { kind: 'feed', text: '+4,000 XP · Lv 35', tone: 'xp' });
  expect(partialHtml).toContain('<b>To cap:</b> +4,000 XP (stays Lv 35) · Uses 1 Basic.');
  expect(partialHtml).not.toContain('Lv 35 →');
  expect(partialHtml).toContain('data-tone="xp"');
  expect(partialHtml).toContain('+4,000 XP · Lv 35');

  // Capped omits previews
  owned.level = CONFIG.growth.levelCap; owned.xp = 0;
  const cappedHtml = renderLevelUp(state, owned, icons);
  expect(cappedHtml).not.toContain('class="level-previews"');
  expect(cappedHtml).not.toContain('<b>To cap:</b>');

  // Evolve renders optional ProgressionFeedback banner including E2/E4 anchor text
  const evo = hero('wiz', 12, 2, 1);
  const evoHtml = renderEvolve(evo.state, evo.owned, icons, { kind: 'evolve', text: 'Evolved to E2 · +20% Fireball potency · +180 Power', tone: 'gain' });
  expect(evoHtml).toContain('class="progression-feedback" data-tone="gain" role="status"');
  expect(evoHtml).toContain('Evolved to E2 · +20% Fireball potency · +180 Power');
});

it('diffs rune substats across new unlocks, upgrades, multi-milestone auto-enhance, and unchanged rows', () => {
  // Newly unlocked substat
  const added = diffRuneSubstats(
    [{ stat: 'atk', value: 10, rolls: 1 }],
    [{ stat: 'atk', value: 10, rolls: 1 }, { stat: 'critChance', value: 0.032, rolls: 1 }],
  );
  expect(added).toEqual([
    { stat: 'atk', value: 10, rolls: 1, change: 'unchanged', rollsAdded: 0, valueDelta: 0 },
    { stat: 'critChance', value: 0.032, rolls: 1, change: 'new', rollsAdded: 1, valueDelta: 0.032 },
  ]);

  // Upgraded existing substat
  const upgraded = diffRuneSubstats(
    [{ stat: 'atk', value: 10, rolls: 1 }, { stat: 'hp', value: 40, rolls: 1 }],
    [{ stat: 'atk', value: 22, rolls: 2 }, { stat: 'hp', value: 40, rolls: 1 }],
  );
  expect(upgraded[0]).toEqual({ stat: 'atk', value: 22, rolls: 2, change: 'upgraded', rollsAdded: 1, valueDelta: 12 });
  expect(upgraded[1]).toEqual({ stat: 'hp', value: 40, rolls: 1, change: 'unchanged', rollsAdded: 0, valueDelta: 0 });

  // Multi-milestone diff (autoEnhanceRune adding a substat and upgrading another in one pass)
  const multi = diffRuneSubstats(
    [{ stat: 'atk', value: 10, rolls: 1 }, { stat: 'def', value: 6, rolls: 1 }, { stat: 'spd', value: 3, rolls: 1 }],
    [
      { stat: 'atk', value: 34, rolls: 3 },
      { stat: 'def', value: 6, rolls: 1 },
      { stat: 'spd', value: 3, rolls: 1 },
      { stat: 'critDamage', value: 0.08, rolls: 1 },
    ],
  );
  expect(multi).toEqual([
    { stat: 'atk', value: 34, rolls: 3, change: 'upgraded', rollsAdded: 2, valueDelta: 24 },
    { stat: 'def', value: 6, rolls: 1, change: 'unchanged', rollsAdded: 0, valueDelta: 0 },
    { stat: 'spd', value: 3, rolls: 1, change: 'unchanged', rollsAdded: 0, valueDelta: 0 },
    { stat: 'critDamage', value: 0.08, rolls: 1, change: 'new', rollsAdded: 1, valueDelta: 0.08 },
  ]);
});
