import { describe, expect, it } from 'vitest';
import { GroupGate, eventCues } from '../src/audio';
import { CONFIG, ticksForSeconds } from '../src/config';
import { combatLabelKey, combatLabelKind, groupCombatLabels } from '../src/core/damage-labels';
import { boundsOverlap, layoutCombatPopups } from '../src/core/damage-popups';
import { createState } from '../src/core/game';
import type { GameEvent, Progress } from '../src/core/model';
import { stageBannerLayout } from '../src/motion';
import { CORRIDOR_THEMES, corridorBiome, type CorridorBiome } from '../src/pixel-ui';

const makeEvent = (data: GameEvent['data'], tick = 10, seq = 1): GameEvent => ({ seq, tick, data });

describe('shield label grouping and layout', () => {
  it('isolates shield absorbs from hit, crit, dot, and heal while coalescing same-bucket absorbs', () => {
    const bucket = 4;
    expect(combatLabelKind({ shield: true })).toBe('shield');
    expect(combatLabelKind({ heal: true })).toBe('heal');
    expect(combatLabelKind({ crit: true })).toBe('crit');
    expect(combatLabelKind({ dot: true })).toBe('dot');
    expect(combatLabelKind({})).toBe('hit');

    const shieldA = { targetId: 'hero-1', tick: 8, amount: 30, shield: true };
    const shieldB = { targetId: 'hero-1', tick: 9, amount: 18, shield: true };
    const hit = { targetId: 'hero-1', tick: 8, amount: 22 };
    const crit = { targetId: 'hero-1', tick: 8, amount: 44, crit: true };
    const dot = { targetId: 'hero-1', tick: 8, amount: 11, dot: true };
    const heal = { targetId: 'hero-1', tick: 8, amount: 25, heal: true };

    const shieldKey = combatLabelKey(shieldA, bucket);
    expect(shieldKey).toBe(combatLabelKey(shieldB, bucket));
    for (const other of [hit, crit, dot, heal]) {
      expect(shieldKey).not.toBe(combatLabelKey(other, bucket));
    }

    const groups = groupCombatLabels([shieldA, shieldB, hit, crit, dot, heal], bucket);
    expect(groups).toHaveLength(5);
    const shieldGroup = groups.find(group => group.kind === 'shield');
    expect(shieldGroup).toMatchObject({ amount: 48, kind: 'shield', shield: true, crit: false, dot: false, heal: false });
    expect(groups.filter(group => group.kind !== 'shield').every(group => group.shield === false)).toBe(true);
  });

  it('formats BLK <amount>, sets shield: true, and separates simultaneous partial-absorb pairs without overlap', () => {
    const measure = (label: string, size: number): number => Math.ceil(label.length * size * 0.62);
    const anchors = new Map([
      ['hero-1', { x: 240, headTop: 78 }],
      ['hero-2', { x: 320, headTop: 78 }],
    ]);
    const field = { x: 0, width: 640, minY: 36, maxY: 120 };

    const groups = groupCombatLabels([
      { targetId: 'hero-1', tick: 10, amount: 48, shield: true },
      { targetId: 'hero-1', tick: 10, amount: 19 },
      { targetId: 'hero-2', tick: 10, amount: 35, shield: true },
      { targetId: 'hero-2', tick: 10, amount: 62, crit: true },
    ], 1);

    for (const reducedMotion of [false, true]) {
      const laid = layoutCombatPopups({
        groups, clock: 11, normalLifetime: 13, measure, anchors, field,
        bodyPx: 12, critFontPx: 15, critSuffix: '!', risePx: 32, tickMs: 50, reducedMotion,
      });

      const h1 = laid.filter(popup => popup.targetId === 'hero-1');
      const h2 = laid.filter(popup => popup.targetId === 'hero-2');
      expect(h1).toHaveLength(2);
      expect(h2).toHaveLength(2);

      const h1Shield = h1.find(popup => popup.shield);
      const h1Hit = h1.find(popup => !popup.shield);
      expect(h1Shield?.label).toBe('BLK 48');
      expect(h1Shield?.shield).toBe(true);
      expect(h1Hit?.label).toBe('-19');
      expect(h1Hit?.shield).toBe(false);
      expect(boundsOverlap(h1Shield!.bounds, h1Hit!.bounds)).toBe(false);

      const h2Shield = h2.find(popup => popup.shield);
      const h2Crit = h2.find(popup => popup.crit);
      expect(h2Shield?.label).toBe('BLK 35');
      expect(h2Crit?.label).toBe('-62!');
      expect(boundsOverlap(h2Shield!.bounds, h2Crit!.bounds)).toBe(false);
    }
  });
});

describe('stage and boss celebration banner layout', () => {
  it('returns STAGE 1-2 CLEAR on a fresh first clear and slides y 40 -> 36 inside the lane ceiling', () => {
    const state = createState(1);
    state.tick = 100;
    state.progress = { kind: 'PUSHING', stage: 3 };
    state.events = [
      makeEvent({ type: 'clear', stage: 2, first: true, durationSeconds: 18 }, 100, 1),
    ];

    const start = stageBannerLayout(state, 80, false);
    expect(start).toEqual({ label: 'STAGE 1-2 CLEAR', boss: false, y: 40, alpha: 1 });
    expect(start!.y).toBeGreaterThanOrEqual(80 - 48);

    // 1 tick = 50 ms -> 40 ms step -> enterFromY 12 - 1*2 = 10 -> y = 38.
    state.tick = 101;
    expect(stageBannerLayout(state, 80, false)).toMatchObject({ label: 'STAGE 1-2 CLEAR', boss: false, y: 38, alpha: 1 });

    // 2 ticks = 100 ms -> settled at y = 36.
    state.tick = 102;
    expect(stageBannerLayout(state, 80, false)).toMatchObject({ label: 'STAGE 1-2 CLEAR', boss: false, y: 36, alpha: 1 });

    // Reduced motion freezes at y = 36, alpha = 1 even at age 0 or during fade window.
    state.tick = 100;
    expect(stageBannerLayout(state, 80, true)).toEqual({ label: 'STAGE 1-2 CLEAR', boss: false, y: 36, alpha: 1 });
    state.tick = 100 + Math.floor(1760 / 50);
    expect(stageBannerLayout(state, 80, true)).toEqual({ label: 'STAGE 1-2 CLEAR', boss: false, y: 36, alpha: 1 });

    // Hidden at and after 1920 ms (39 ticks = 1950 ms >= 1920 ms).
    state.tick = 100 + Math.ceil(1920 / 50);
    expect(stageBannerLayout(state, 80, false)).toBeNull();
    expect(stageBannerLayout(state, 80, true)).toBeNull();
  });

  it('returns BOSS 1-5 READY on BOSS_READY and null in Reliquary Halls', () => {
    const state = createState(1);
    state.tick = 200;
    state.progress = { kind: 'BOSS_READY', stage: 4, bossStage: 5, failedPower: 0, bossLosses: 0 };
    state.events = [
      makeEvent({ type: 'clear', stage: 4, first: true, durationSeconds: 20 }, 198, 2),
    ];

    const bossBanner = stageBannerLayout(state, 80, false);
    expect(bossBanner).toEqual({ label: 'BOSS 1-5 READY', boss: true, y: 36, alpha: 1 });

    // Reliquary Halls never display campaign stage/boss banners.
    state.progress = {
      kind: 'HALL',
      stage: 10,
      hall: 'embers',
      floor: 1,
      activeFloor: 1,
      campaign: { kind: 'PUSHING', stage: 11 },
    };
    expect(stageBannerLayout(state, 80, false)).toBeNull();

    // Non-first clears do not show a stage-clear banner.
    state.progress = { kind: 'FARMING', stage: 4, failedStage: 5, retryAtTick: 500, failedPower: 100, failures: 1 };
    state.events = [
      makeEvent({ type: 'clear', stage: 4, first: false, durationSeconds: 20 }, 200, 3),
    ];
    expect(stageBannerLayout(state, 80, false)).toBeNull();

    // Also hides after full stageCueSeconds window.
    state.progress = { kind: 'PUSHING', stage: 2 };
    state.events = [makeEvent({ type: 'clear', stage: 1, first: true, durationSeconds: 15 }, 200, 4)];
    state.tick = 200 + ticksForSeconds(CONFIG.view.stageCueSeconds);
    expect(stageBannerLayout(state, 80, false)).toBeNull();
  });
});

describe('crit and shield-absorb audio routing and throttling', () => {
  it('routes enemy crits, normal hits, hero hits, and shield absorbs to the expected cues', () => {
    expect(eventCues(makeEvent({ type: 'hit', attackerId: 'h1', targetId: 'e1', damage: 50, side: 'enemy', crit: true }))).toEqual(['group:crit']);
    expect(eventCues(makeEvent({ type: 'hit', attackerId: 'h1', targetId: 'e1', damage: 25, side: 'enemy' }))).toEqual(['group:hit']);
    expect(eventCues(makeEvent({ type: 'hit', attackerId: 'e1', targetId: 'h1', damage: 25, side: 'hero', crit: true }))).toEqual([]);
    expect(eventCues(makeEvent({ type: 'hit', attackerId: 'e1', targetId: 'h1', damage: 25, side: 'hero' }))).toEqual([]);
    expect(eventCues(makeEvent({ type: 'shieldAbsorb', attackerId: 'e1', targetId: 'h1', amount: 32 }))).toEqual(['group:shield_absorb']);
  });

  it('picks hit_1..3 with distinct pitch/gain, no immediate repeats, and enforces minIntervalMs and maxVoices', () => {
    const validKeys = new Set(['hit_1', 'hit_2', 'hit_3']);
    let seed = 17;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

    const critGate = new GroupGate(rng);
    const critKeys: string[] = [];
    for (let t = 0; t < 1500; t += 60) {
      const pick = critGate.pick('crit', t, () => 10);
      expect(pick).not.toBeNull();
      expect(validKeys.has(pick!.key)).toBe(true);
      expect(pick!.rate).toBeGreaterThan(1.15);
      expect(pick!.gainScale).toBeCloseTo(1.12, 5);
      critKeys.push(pick!.key);
    }
    expect(critKeys.every((key, i) => i === 0 || key !== critKeys[i - 1])).toBe(true);

    // minIntervalMs = 55 for crit
    const critInterval = new GroupGate(() => 0.4);
    expect(critInterval.pick('crit', 100, () => 10)).not.toBeNull();
    expect(critInterval.pick('crit', 154, () => 10)).toBeNull();
    expect(critInterval.pick('crit', 155, () => 10)).not.toBeNull();

    // maxVoices = 2 for crit
    const critVoices = new GroupGate(() => 0.5);
    expect(critVoices.pick('crit', 0, () => 1000)).not.toBeNull();
    expect(critVoices.pick('crit', 60, () => 1000)).not.toBeNull();
    expect(critVoices.pick('crit', 120, () => 1000)).toBeNull();

    const shieldGate = new GroupGate(rng);
    const shieldKeys: string[] = [];
    for (let t = 0; t < 1500; t += 70) {
      const pick = shieldGate.pick('shield_absorb', t, () => 10);
      expect(pick).not.toBeNull();
      expect(validKeys.has(pick!.key)).toBe(true);
      expect(pick!.rate).toBeLessThan(0.8);
      expect(pick!.gainScale).toBeCloseTo(0.78, 5);
      shieldKeys.push(pick!.key);
    }
    expect(shieldKeys.every((key, i) => i === 0 || key !== shieldKeys[i - 1])).toBe(true);

    // minIntervalMs = 65 and maxVoices = 2 for shield_absorb
    const shieldThrottle = new GroupGate(() => 0.5);
    expect(shieldThrottle.pick('shield_absorb', 0, () => 1000)).not.toBeNull();
    expect(shieldThrottle.pick('shield_absorb', 64, () => 1000)).toBeNull();
    expect(shieldThrottle.pick('shield_absorb', 65, () => 1000)).not.toBeNull();
    expect(shieldThrottle.pick('shield_absorb', 130, () => 1000)).toBeNull();
  });
});

describe('corridor biome precedence and themes', () => {
  it('resolves active hall > boss fight > chapter 2 > chapter 1', () => {
    const cases: [Progress, CorridorBiome][] = [
      [{ kind: 'PUSHING', stage: 1 }, 'chapter1'],
      [{ kind: 'PUSHING', stage: 10 }, 'chapter1'],
      [{ kind: 'FARMING', stage: 5, failedStage: 6, retryAtTick: 100, failedPower: 50, failures: 1 }, 'chapter1'],
      [{ kind: 'BOSS_READY', stage: 9, bossStage: 10, failedPower: 0, bossLosses: 0 }, 'chapter1'],
      [{ kind: 'PUSHING', stage: 11 }, 'chapter2'],
      [{ kind: 'PUSHING', stage: 20 }, 'chapter2'],
      [{ kind: 'FARMING', stage: 14, failedStage: 15, retryAtTick: 100, failedPower: 50, failures: 1 }, 'chapter2'],
      [{ kind: 'BOSS_READY', stage: 19, bossStage: 20, failedPower: 0, bossLosses: 0 }, 'chapter2'],
      [{ kind: 'COMPLETE', stage: 20 }, 'chapter2'],
      [{ kind: 'BOSS_FIGHT', stage: 10, failedPower: 0, bossLosses: 0 }, 'boss'],
      [{ kind: 'BOSS_FIGHT', stage: 20, failedPower: 0, bossLosses: 0 }, 'boss'],
      [{ kind: 'HALL', stage: 10, hall: 'embers', floor: 1, activeFloor: 1, campaign: { kind: 'BOSS_FIGHT', stage: 10, failedPower: 0, bossLosses: 0 } }, 'embers'],
      [{ kind: 'HALL', stage: 20, hall: 'hexes', floor: 3, activeFloor: 3, campaign: { kind: 'PUSHING', stage: 20 } }, 'hexes'],
      // Inactive hall (activeFloor === 0) farms the campaign frontier stage instead of the hall arena.
      [{ kind: 'HALL', stage: 12, hall: 'embers', floor: 2, activeFloor: 0, campaign: { kind: 'PUSHING', stage: 12 } }, 'chapter2'],
    ];
    for (const [progress, expected] of cases) {
      expect(corridorBiome(progress)).toBe(expected);
    }
  });

  it('defines complete, distinct themes for all five corridor biomes', () => {
    const biomes: CorridorBiome[] = ['chapter1', 'chapter2', 'boss', 'embers', 'hexes'];
    const washes = new Set<string>();
    const torchOuters = new Set<string>();
    const torchGlows = new Set<string>();
    for (const biome of biomes) {
      const theme = CORRIDOR_THEMES[biome];
      expect(theme).toBeDefined();
      expect(theme.wallWash).toBeTruthy();
      expect(theme.ceilingTrim).toBeTruthy();
      expect(theme.floorTint).toBeTruthy();
      expect(theme.torchGlow).toBeTruthy();
      expect(theme.torchOuter).toBeTruthy();
      expect(theme.torchCore).toBeTruthy();
      washes.add(theme.wallWash);
      torchOuters.add(theme.torchOuter);
      torchGlows.add(theme.torchGlow);
    }
    expect(washes.size).toBe(biomes.length);
    expect(torchOuters.size).toBe(biomes.length);
    expect(torchGlows.size).toBe(biomes.length);
  });
});
