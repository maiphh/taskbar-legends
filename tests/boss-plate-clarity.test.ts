import { describe, expect, it } from 'vitest';
import { CONFIG, ticksForSeconds } from '../src/config';
import { beginEncounter } from '../src/core/combat';
import { createState, input } from '../src/core/game';
import { bossCountdownSeconds, bossHpBar, bossHpBarFromUnit } from '../src/core/selectors';
import {
  computeBarSegments,
  countdownUrgency,
  formatCountdown,
  HpTrailTracker,
  layoutBossPlate,
} from '../src/combat-bars';

function startBossFight(stage: 10 | 20) {
  const state = createState(42);
  state.highestCleared = stage - 1;
  state.progress = { kind: 'BOSS_FIGHT', stage, failedPower: 0, bossLosses: 0 };
  beginEncounter(state);
  return state;
}

function startHallFight(hall: 'embers' | 'hexes', floor = 1) {
  const state = createState(42);
  state.highestCleared = 20;
  state.progress = { kind: 'COMPLETE', stage: 20 };
  state.halls.best[hall] = Array.from({ length: floor - 1 }, () => 25);
  input(state, { type: 'pinHall', hall, floor });
  return state;
}

describe('bossCountdownSeconds & bossHpBar selector enrichment', () => {
  it('returns exact timeout countdown for 1-10 (22s), 2-10 (21s), and Reliquary Halls (34s)', () => {
    const ch1 = startBossFight(10);
    expect(bossCountdownSeconds(ch1)).toBe(22);
    expect(bossHpBar(ch1)).toMatchObject({
      secondsRemaining: 22,
      enrageHpPct: 0.3,
      shield: 0,
    });
    ch1.tick = ch1.stageStartedTick + ticksForSeconds(8);
    expect(bossHpBar(ch1)?.secondsRemaining).toBe(14);
    ch1.tick = ch1.stageStartedTick + ticksForSeconds(25);
    expect(bossHpBar(ch1)?.secondsRemaining).toBe(0);

    const ch2 = startBossFight(20);
    expect(bossCountdownSeconds(ch2)).toBe(21);
    expect(bossHpBar(ch2)).toMatchObject({
      secondsRemaining: 21,
      enrageHpPct: 0.3,
    });

    const embers = startHallFight('embers', 1);
    expect(bossCountdownSeconds(embers)).toBe(CONFIG.halls.timeoutSec);
    expect(bossHpBar(embers)).toMatchObject({
      name: 'Gorm Echo · Embers F1',
      secondsRemaining: 34,
      enrageHpPct: 0.35,
    });

    const hexes = startHallFight('hexes', 10);
    expect(bossCountdownSeconds(hexes)).toBe(34);
    expect(bossHpBar(hexes)).toMatchObject({
      name: 'Nyx Echo · Hexes F10',
      secondsRemaining: 34,
      enrageHpPct: 0.55,
    });
  });

  it('uses farmClock.elapsedTicks when active and returns null in farmPad, encounter rest, and non-boss stages', () => {
    const state = startBossFight(10);
    state.stageStartedTick = 0;
    state.tick = ticksForSeconds(2);
    state.farmClock = { scale: 2, minCycleTicks: 200, elapsedTicks: ticksForSeconds(9), remainder: 0 };
    expect(bossCountdownSeconds(state)).toBe(13);
    expect(bossHpBar(state)?.secondsRemaining).toBe(13);

    state.phase = { kind: 'farmPad', settleAtTick: 500, nativeDurationTicks: 100 };
    expect(bossCountdownSeconds(state)).toBeNull();
    expect(bossHpBar(state)?.secondsRemaining).toBeNull();

    state.phase = { kind: 'rest', remainingTicks: 10, next: 'encounter' };
    expect(bossCountdownSeconds(state)).toBeNull();
    expect(bossHpBar(state)?.secondsRemaining).toBeNull();

    // Wave rest inside a boss encounter still keeps countdown active.
    state.phase = { kind: 'rest', remainingTicks: 5, next: 'wave' };
    expect(bossCountdownSeconds(state)).toBe(13);

    const normal = createState(1);
    expect(bossCountdownSeconds(normal)).toBeNull();
    expect(bossHpBar(normal)).toBeNull();
  });

  it('passes through enrageHpPct, shield, and null secondsRemaining in bossHpBarFromUnit', () => {
    const state = startBossFight(10);
    const boss = state.enemies.find(unit => unit.boss)!;
    boss.shield = 420;
    const bar = bossHpBarFromUnit(boss);
    expect(bar.secondsRemaining).toBeNull();
    expect(bar.enrageHpPct).toBe(0.3);
    expect(bar.shield).toBe(420);
    expect(bossHpBar(state)?.shield).toBe(420);
  });
});

describe('formatCountdown & countdownUrgency', () => {
  it('formats M:SS and classifies urgency bands accurately', () => {
    const cases: Array<[number, string, ReturnType<typeof countdownUrgency>]> = [
      [0, '0:00', 'critical'],
      [5, '0:05', 'critical'],
      [6, '0:06', 'warning'],
      [10, '0:10', 'warning'],
      [11, '0:11', 'normal'],
      [34, '0:34', 'normal'],
      [65, '1:05', 'normal'],
    ];
    for (const [seconds, text, urgency] of cases) {
      expect(formatCountdown(seconds)).toBe(text);
      expect(countdownUrgency(seconds)).toBe(urgency);
    }
    expect(formatCountdown(-3)).toBe('0:00');
  });
});

describe('computeBarSegments', () => {
  it('clamps full HP + shield strictly within innerWidth when hp + shield > maxHp', () => {
    const seg = computeBarSegments(1000, 1000, 1000, 400, 32);
    expect(seg.hpPx).toBeGreaterThan(0);
    expect(seg.shieldPx).toBeGreaterThan(0);
    expect(seg.hpPx + seg.shieldPx).toBeLessThanOrEqual(32);
    expect(seg.trailPx).toBe(0);
  });

  it('computes proportional partial HP, shield, and delayed trail segments within bounds', () => {
    const seg = computeBarSegments(500, 1000, 800, 200, 40);
    expect(seg.hpPx).toBe(20);
    expect(seg.shieldPx).toBe(8);
    expect(seg.trailPx).toBe(12);
    expect(seg.hpPx + seg.shieldPx).toBeLessThanOrEqual(40);
    expect(seg.hpPx + seg.trailPx).toBeLessThanOrEqual(40);
  });

  it('keeps tiny positive HP and tiny positive shield visible without overflowing', () => {
    const tinyHp = computeBarSegments(1, 10_000, 1, 0, 32);
    expect(tinyHp.hpPx).toBe(1);
    expect(tinyHp.shieldPx).toBe(0);

    const tinyShieldAtFullHp = computeBarSegments(10_000, 10_000, 10_000, 1, 32);
    expect(tinyShieldAtFullHp.hpPx).toBe(31);
    expect(tinyShieldAtFullHp.shieldPx).toBe(1);
    expect(tinyShieldAtFullHp.hpPx + tinyShieldAtFullHp.shieldPx).toBe(32);

    const tinyHpHugeShield = computeBarSegments(1, 10_000, 1, 10_000, 32);
    expect(tinyHpHugeShield.hpPx).toBe(1);
    expect(tinyHpHugeShield.shieldPx).toBe(31);
    expect(tinyHpHugeShield.hpPx + tinyHpHugeShield.shieldPx).toBe(32);
  });

  it('handles zero HP, zero maxHp, and zero width safely', () => {
    expect(computeBarSegments(0, 1000, 0, 0, 32)).toEqual({ hpPx: 0, trailPx: 0, shieldPx: 0 });
    expect(computeBarSegments(500, 0, 500, 100, 32)).toEqual({ hpPx: 0, trailPx: 0, shieldPx: 0 });
    expect(computeBarSegments(500, 1000, 500, 100, 0)).toEqual({ hpPx: 0, trailPx: 0, shieldPx: 0 });
  });
});

describe('HpTrailTracker', () => {
  it('decays smoothly over ~300 ms and clamps dtMs > 100 ms', () => {
    const tracker = new HpTrailTracker();
    expect(tracker.sample('boss', 1000, 1000, 16, false, false)).toBe(1000);

    // Oversized dtMs (500 ms) must clamp to 100 ms (one third of the 300 ms decay).
    const afterBigDt = tracker.sample('boss', 700, 1000, 500, false, false);
    expect(afterBigDt).toBeCloseTo(900, 5);

    const afterSecond = tracker.sample('boss', 700, 1000, 100, false, false);
    expect(afterSecond).toBeCloseTo(800, 5);

    const afterThird = tracker.sample('boss', 700, 1000, 100, false, false);
    expect(afterThird).toBe(700);
  });

  it('snaps upward immediately on heals', () => {
    const tracker = new HpTrailTracker();
    tracker.sample('hero', 1000, 1000, 16, false, false);
    const trailing = tracker.sample('hero', 500, 1000, 50, false, false);
    expect(trailing).toBeGreaterThan(500);
    expect(trailing).toBeLessThan(1000);

    const healed = tracker.sample('hero', 950, 1000, 16, false, false);
    expect(healed).toBe(950);
  });

  it('freezes while paused and snaps immediately under reducedMotion', () => {
    const tracker = new HpTrailTracker();
    tracker.sample('boss', 1000, 1000, 16, false, false);
    const pausedTrail = tracker.sample('boss', 600, 1000, 100, true, false);
    expect(pausedTrail).toBe(1000);
    expect(tracker.sample('boss', 600, 1000, 100, true, false)).toBe(1000);

    // Unpausing resumes decay smoothly from the frozen trail.
    const resumed = tracker.sample('boss', 600, 1000, 100, false, false);
    expect(resumed).toBeLessThan(1000);
    expect(resumed).toBeGreaterThan(600);

    // Reduced motion disables the trail immediately.
    expect(tracker.sample('boss', 400, 1000, 16, false, true)).toBe(400);
  });

  it('resets on encounter change and prunes dead/despawned units', () => {
    const tracker = new HpTrailTracker();
    tracker.sample('u1', 1000, 1000, 16, false, false);
    tracker.sample('u2', 1000, 1000, 16, false, false);
    expect(tracker.sample('u1', 500, 1000, 50, false, false)).toBeGreaterThan(500);
    expect(tracker.sample('u2', 500, 1000, 50, false, false)).toBeGreaterThan(500);

    tracker.prune(new Set(['u1']));
    // u2 was pruned so sampling it again starts fresh at its current HP.
    expect(tracker.sample('u2', 500, 1000, 16, false, false)).toBe(500);
    // u1 still has its active trail.
    expect(tracker.sample('u1', 500, 1000, 0, true, false)).toBeGreaterThan(500);

    tracker.reset();
    expect(tracker.sample('u1', 500, 1000, 16, false, false)).toBe(500);

    // Death removes the unit immediately.
    tracker.sample('u3', 100, 100, 16, false, false);
    expect(tracker.sample('u3', 0, 100, 16, false, false)).toBe(0);
    expect(tracker.sample('u3', 40, 100, 16, false, false)).toBe(40);
  });
});

describe('layoutBossPlate', () => {
  const measure = (text: string, bold = false) => text.length * (bold ? 8 : 7);

  it('lays out name, status row, telegraph, HP, and timer without overlap at 640, 960, and 1280 widths', () => {
    for (const width of [640, 960, 1280]) {
      const layout = layoutBossPlate({
        width,
        name: 'Nyx Echo · Hexes F10',
        hpText: '18420/24500',
        warningText: 'CLEAVE!',
        timerText: '0:08',
        statusWidth: 74,
        measureText: measure,
      });

      const nameRight = layout.nameX + measure(layout.nameText, true);
      expect(layout.nameText.length).toBeGreaterThan(0);
      expect(nameRight).toBeLessThan(layout.statusLeftX);
      expect(layout.statusLeftX).toBeLessThan(layout.statusRightX);
      expect(layout.warningX).not.toBeNull();
      expect(layout.statusRightX).toBeLessThan(layout.warningX!);
      expect(layout.warningX! + layout.warningWidth).toBeLessThan(layout.hpX);
      expect(layout.timerX).not.toBeNull();
      expect(layout.hpX + layout.hpWidth).toBeLessThan(layout.timerX!);
      expect(layout.timerX! + layout.timerWidth).toBeLessThanOrEqual(width - 10);
    }
  });

  it('ellipsizes long boss names cleanly when horizontal space is tight and omits timer when null', () => {
    const tight = layoutBossPlate({
      width: 380,
      name: 'Nyx Echo · Hexes F10 Sovereign of the Eternal Reliquary',
      hpText: '18420/24500',
      warningText: 'ENRAGE!',
      timerText: '0:04',
      statusWidth: 74,
      measureText: measure,
    });
    expect(tight.nameText.endsWith('…')).toBe(true);
    expect(tight.nameX + measure(tight.nameText, true)).toBeLessThan(tight.statusLeftX);

    const noTimer = layoutBossPlate({
      width: 640,
      name: 'Gorm, the Ashen Brute',
      hpText: '1200/3000',
      warningText: '',
      timerText: null,
      statusWidth: 0,
      measureText: measure,
    });
    expect(noTimer.timerX).toBeNull();
    expect(noTimer.warningX).toBeNull();
    expect(noTimer.hpX + noTimer.hpWidth).toBe(630);
    expect(noTimer.nameX + measure(noTimer.nameText, true)).toBeLessThan(noTimer.hpX);
  });
});
