import { readFileSync } from 'node:fs';
import { expect, it, describe } from 'vitest';
import { CONFIG } from '../src/config';
import { expectedCritMultiplier, resolveCrit, rollCrit } from '../src/core/crit';
import { combatLabelKey, groupCombatLabels } from '../src/core/damage-labels';
import { boundsOverlap, critScale, CRIT_SCALE_IN_MS, CRIT_SCALE_PEAK, CRIT_SCALE_SETTLE, layoutCombatPopups, POPUP_MAX_PER_TARGET } from '../src/core/damage-popups';
import { blankEquipment, heroStats } from '../src/core/economy';
import { beginEncounter } from '../src/core/combat';
import { createState, snapshot, step } from '../src/core/game';
import { decodeSave } from '../src/core/save';
import { getPartyHeroDefinition, getPartyHeroDefinitions } from '../src/core/party-definitions';
import { displayPower, powerParts } from '../src/core/power';

const fixture = (seed = 7) => createState(seed, { starterGear: false });

function hits(state: ReturnType<typeof createState>) {
  return state.events.filter(event => event.data.type === 'hit');
}

function press(state: ReturnType<typeof createState>, ticks = 400, critChance?: number) {
  const front = state.enemies[0], hero = state.party[0];
  if (!front || !hero) throw new Error('Fixture missing units');
  front.x = hero.x + 40; front.speed = 0;
  if (critChance !== undefined) {
    for (const unit of state.party) unit.critChance = critChance;
    for (const unit of state.enemies) unit.critChance = 0;
  }
  step(state, ticks);
}

describe('resolveCrit / rollCrit', () => {
  it('does not consume RNG when the instance is not critable or chance is 0', () => {
    const state = { rng: 123 };
    expect(rollCrit(state, 10, false, 1, 2)).toEqual({ amount: 10, crit: false });
    expect(state.rng).toBe(123);
    expect(rollCrit(state, 10, true, 0, 2)).toEqual({ amount: 10, crit: false });
    expect(state.rng).toBe(123);
  });

  it('applies the crit damage multiplier when the roll is below chance', () => {
    expect(resolveCrit(10, true, 0.5, 1.5, 0)).toEqual({ amount: 15, crit: true });
    expect(resolveCrit(10, true, 0.5, 1.5, 0.5)).toEqual({ amount: 10, crit: false });
    expect(resolveCrit(10, false, 1, 3, 0)).toEqual({ amount: 10, crit: false });
    const again = { rng: 1 };
    expect(rollCrit(again, 20, true, 1, 1.5)).toEqual({ amount: 30, crit: true });
    expect(again.rng).not.toBe(1);
  });
});

describe('live combat determinism and tagging', () => {
  it('reproduces the same hits, crit flags, and RNG for the same seed', () => {
    const a = fixture(11), b = fixture(11);
    press(a, 500, 1); press(b, 500, 1);
    const aHits = hits(a), bHits = hits(b);
    expect(aHits.length).toBeGreaterThan(0);
    expect(aHits).toEqual(bHits);
    expect(a.rng).toBe(b.rng);
    expect(snapshot(a)).toBe(snapshot(b));
    expect(aHits.filter(event => event.data.type === 'hit' && event.data.attackerId.startsWith('hero-') && !event.data.dot)
      .every(event => event.data.type === 'hit' && event.data.crit === true)).toBe(true);
  });

  it('does not mark or roll crits when chance is 0, and 100% crits are 1.5× the 0% twin', () => {
    const none = fixture(13), all = fixture(13);
    for (const state of [none, all]) {
      for (const enemy of state.enemies) { enemy.hp = enemy.maxHp = 10_000; }
    }
    press(none, 240, 0); press(all, 240, 1);
    const normal = hits(none).filter(event => event.data.type === 'hit' && !event.data.dot && event.data.attackerId.startsWith('hero-'));
    const crits = hits(all).filter(event => event.data.type === 'hit' && !event.data.dot && event.data.attackerId.startsWith('hero-'));
    expect(normal.length).toBeGreaterThan(0);
    expect(normal.every(event => event.data.type === 'hit' && !event.data.crit)).toBe(true);
    expect(crits.length).toBe(normal.length);
    expect(crits.every(event => event.data.type === 'hit' && event.data.crit === true)).toBe(true);
    const scaled = normal.map((event, i) => {
      if (event.data.type !== 'hit' || crits[i]?.data.type !== 'hit') throw new Error('hit');
      return { base: event.data.damage, crit: crits[i]!.data.damage };
    });
    expect(scaled.some(row => row.crit === Math.max(1, Math.round(row.base * 1.5)))).toBe(true);
    expect(none.rng).not.toBe(all.rng);
  });

  it('never tags DoT or heal events as crits', () => {
    const state = fixture(21);
    press(state, 800, 1);
    const dots = hits(state).filter(event => event.data.type === 'hit' && event.data.dot);
    const heals = state.events.filter(event => event.data.type === 'heal');
    for (const event of dots) {
      if (event.data.type !== 'hit') throw new Error('hit');
      expect(event.data.crit).toBeUndefined();
    }
    expect(heals.every(event => event.data.type === 'heal')).toBe(true);
  });
});

describe('critable flags', () => {
  it('defaults damaging basics and actives to critable, and marks heals, shields, buffs and weakens false', () => {
    const falseActives = new Set(['guardian-shield', 'wide-guardian-shield', 'heavy-guardian-shield', 'bruiser-heal', 'priest-burst-heal', 'banner-buff', 'weaken', 'defense-break']);
    const falsePassives = new Set(['intercept', 'bruiser-fourth-heal', 'priest-heal-guard', 'first-weaken-shield', 'living-banner', 'fourth-basic-guard']);
    for (const def of getPartyHeroDefinitions()) {
      expect(def.basic.critable).toBe(true);
      expect(def.active.critable).toBe(!falseActives.has(def.active.id));
      expect(def.passive.critable).toBe(!falsePassives.has(def.passive.id));
    }
    expect(getPartyHeroDefinition('mw2').active.critable).toBe(false);
    expect(getPartyHeroDefinition('priest').active.critable).toBe(false);
  });
});

describe('popup size', () => {
  it('keeps crit popups modestly larger than body text, including at the punch peak', () => {
    const popup = CONFIG.combat.crit.popup;
    const body = CONFIG.ui.font.body.cssPx;
    expect(popup.fontPx / body).toBeGreaterThanOrEqual(1.2);
    expect(popup.fontPx / body).toBeLessThanOrEqual(1.4);
    expect((popup.fontPx * popup.scalePunchStart) / body).toBeLessThanOrEqual(1.45);
    expect(popup.scalePunchStart).toBeGreaterThan(1);
    expect(popup.scalePunchStart).toBeLessThanOrEqual(1.16);
    expect(popup.suffix).toBe('!');
  });
});

describe('popup tagging', () => {
  it('keeps crits in a separate bucket from normal hits and stacks two crits in the same window', () => {
    const bucket = 4;
    const normal = { targetId: 'e1', tick: 8, amount: 8, crit: false };
    const crit = { targetId: 'e1', tick: 9, amount: 12, crit: true };
    const crit2 = { targetId: 'e1', tick: 10, amount: 15, crit: true };
    expect(combatLabelKey(normal, bucket)).not.toBe(combatLabelKey(crit, bucket));
    const groups = groupCombatLabels([normal, crit, crit2], bucket);
    expect(groups).toHaveLength(2);
    const critGroup = groups.find(group => group.crit);
    expect(critGroup).toMatchObject({ amount: 27, kind: 'crit', targetId: 'e1' });
    expect(groups.find(group => !group.crit)).toMatchObject({ amount: 8, kind: 'hit' });
  });
});


describe('popup layout', () => {
  const measure = (label: string, size: number): number => Math.ceil(label.length * size * 0.62);
  const anchors = new Map([['e1', { x: 320, headTop: 78 }]]);
  const field = { x: 0, width: 640, minY: 36, maxY: 120 };
  const layoutAt = (groups: ReturnType<typeof groupCombatLabels>, clock: number, reducedMotion = false) => layoutCombatPopups({
    groups, clock, normalLifetime: 13, measure, anchors, field,
    bodyPx: 12, critFontPx: 15, critSuffix: '!', risePx: 32, tickMs: 50, reducedMotion,
  });

  it('keeps a burst of 8 hits on the same target from overlapping by bounding box', () => {
    const events = Array.from({ length: 8 }, (_, i) => ({
      targetId: 'e1', tick: 10 + i, amount: 10 + i * 3, crit: i === 2 || i === 5,
    }));
    const groups = groupCombatLabels(events, 1);
    expect(groups).toHaveLength(8);
    for (const clock of [16, 17, 18, 20, 22]) {
      const laid = layoutAt(groups, clock).filter(popup => popup.alpha > 0.05);
      expect(laid.length).toBeGreaterThan(0);
      expect(laid.length).toBeLessThanOrEqual(POPUP_MAX_PER_TARGET);
      for (let i = 0; i < laid.length; i += 1) {
        for (let j = i + 1; j < laid.length; j += 1) {
          expect(boundsOverlap(laid[i]!.bounds, laid[j]!.bounds), `overlap at clock ${clock}: ${laid[i]!.label} vs ${laid[j]!.label}`).toBe(false);
        }
      }
    }
  });

  it('keeps crits above the head and never lets a normal cover a crit', () => {
    const groups = groupCombatLabels([
      { targetId: 'e1', tick: 12, amount: 20, crit: false },
      { targetId: 'e1', tick: 13, amount: 40, crit: true },
      { targetId: 'e1', tick: 14, amount: 18, crit: false },
    ], 1);
    const laid = layoutAt(groups, 16);
    const crit = laid.find(popup => popup.crit);
    expect(crit).toBeDefined();
    expect(crit!.bounds.bottom).toBeLessThanOrEqual(78 + 2);
    for (const normal of laid.filter(popup => !popup.crit)) {
      expect(boundsOverlap(crit!.bounds, normal.bounds)).toBe(false);
    }
  });

  it('pops a crit to 1.8× then settles to 1.25×, and skips the motion when reduced', () => {
    expect(critScale(CRIT_SCALE_IN_MS, false)).toBeCloseTo(CRIT_SCALE_PEAK, 5);
    expect(critScale(400, false)).toBe(CRIT_SCALE_SETTLE);
    expect(critScale(20, true)).toBe(CRIT_SCALE_SETTLE);
    const moving = layoutAt(groupCombatLabels([{ targetId: 'e1', tick: 10, amount: 40, crit: true }], 1), 10.4);
    const still = layoutAt(groupCombatLabels([{ targetId: 'e1', tick: 10, amount: 40, crit: true }], 1), 10.4, true);
    expect(moving[0]?.scale).toBeGreaterThan(1.4);
    expect(still[0]?.scale).toBe(CRIT_SCALE_SETTLE);
    expect(still[0]?.flash).toBe(0);
    expect(still[0]?.shakeX).toBe(0);
  });
});

describe('Power term and save compatibility', () => {
  it('includes expected crit in the Power offense term without consuming RNG', () => {
    const state = createState(31);
    const rng = state.rng;
    const hero = state.roster.find(h => h.id === 'mw1')!;
    const stats = heroStats(state, hero);
    const parts = powerParts(hero, stats);
    expect(parts.offense).toBe(stats.atk * (CONFIG.power.refIntervalTicks / stats.attackTicks) * CONFIG.power.atkWeight * expectedCritMultiplier(stats.critChance, stats.critDamage));
    expect(displayPower(state, hero)).toBe(parts.total);
    expect(state.rng).toBe(rng);
  });

  it('loads a pre-crit save whose gear has no crit fields and still reports base crit stats', () => {
    const raw = JSON.parse(readFileSync(new URL('./fixtures/save-v2-pre-quests.json', import.meta.url), 'utf8')) as { state?: { inventory?: { stats?: Record<string, number> }[] } };
    for (const item of raw.state?.inventory ?? []) {
      expect(item.stats?.critChance).toBeUndefined();
      expect(item.stats?.critDamage).toBeUndefined();
    }
    const state = decodeSave(raw).state;
    expect(state.balance).toBe('1.13.0');
    const hero = state.roster[0];
    if (!hero) throw new Error('fixture roster');
    const stats = heroStats(state, { ...hero, equipment: blankEquipment() });
    expect(stats.critChance).toBeGreaterThan(0);
    expect(stats.critDamage).toBe(1.5);
    beginEncounter(state);
    expect(state.party[0]?.critChance).toBe(stats.critChance);
  });
});
