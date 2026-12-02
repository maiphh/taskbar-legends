import { describe, expect, it } from 'vitest';
import { CONFIG, TICK_MS } from '../src/config';
import { createState, load, snapshot, step } from '../src/core/game';
import { addUnitStatus } from '../src/core/status-effects';
import { partyCombatTick, previewTurnOrder, turnSpd } from '../src/core/party-combat';
import { advanceTurnMeter, nextActor, spendTurn, type GaugeUnit } from '../src/core/turn/action-bar';
import { settleVisibleFrame } from '../src/frame-budget';
import { offlineFarmContext } from '../src/core/farm-proof';
import { baseHeroSpd, getPartyHeroDefinition } from '../src/core/party-definitions';

const meter = (id: string, side: GaugeUnit['side'], spd: number, slot = 0): GaugeUnit =>
  ({ id, side, slot, spd, hp: 1, gauge: 0, statuses: [] });

describe('speed-driven turns', () => {
  it('gives 200 SPD twice the turns of 100 SPD over 30,000 meter steps', () => {
    const units = [meter('fast', 'party', 200), meter('slow', 'enemy', 100)];
    const counts = { fast: 0, slow: 0 };
    for (let i = 0; i < 30_000; i++) {
      const actor = advanceTurnMeter(units);
      if (!actor) continue;
      counts[actor === units[0] ? 'fast' : 'slow']++;
      spendTurn(actor);
      expect(actor.gauge).toBe(0);
    }
    expect(counts.slow).toBeGreaterThan(1000);
    expect(counts.fast / counts.slow).toBeGreaterThanOrEqual(1.9);
    expect(counts.fast / counts.slow).toBeLessThanOrEqual(2.1);
  });

  it('orders ready actors by AP, effective SPD, side, then formation slot', () => {
    const units = [meter('left', 'party', 100), meter('right', 'party', 100, 1),
      meter('enemy', 'enemy', 100), meter('fast', 'enemy', 110, 1), meter('overflow', 'enemy', 90, 2)];
    for (const unit of units) unit.gauge = CONFIG.combat.turns.threshold;
    units[4]!.gauge++;
    const order = units.map(() => { const actor = nextActor(units)!; spendTurn(actor); return actor.id; });
    expect(order).toEqual(['overflow', 'fast', 'left', 'right', 'enemy']);
  });

  it('forecasts the actual next 30 actions from a partial fill without touching the battle or RNG', () => {
    const state = createState(876);
    state.enemies = state.enemies.slice(0, 1);
    for (const unit of [...state.party, ...state.enemies]) {
      unit.moving = false;
      unit.gauge = 1234 * (unit.slot + 1);
      unit.hp = unit.maxHp = 100_000;
    }
    const before = structuredClone(state);
    const forecast = previewTurnOrder(state, 30).map(unit => unit.id);
    expect(state).toEqual(before);
    const sequence: string[] = [];
    for (let i = 0; i < 2000 && sequence.length < forecast.length; i++) {
      state.tick++;
      partyCombatTick(state);
      for (const event of state.events) {
        if (event.tick === state.tick && event.data.type === 'actionStart') sequence.push(event.data.unitId);
      }
    }
    expect(sequence).toEqual(forecast);
  });

  it.each(['stun', 'sleep', 'petrification'])('freezes the owner cooldown on a skipped %s turn', control => {
    const state = createState(19), owner = state.party[0]!;
    for (const enemy of state.enemies) enemy.moving = false;
    owner.cooldowns = { 'guardian-shield': 2 };
    owner.gauge = CONFIG.combat.turns.threshold;
    addUnitStatus(state, state.enemies[0]!, owner, control, 1, 0, state.tick);
    step(state);
    expect(owner.gauge).toBe(0);
    expect(owner.cooldowns['guardian-shield']).toBe(2);
    expect(owner.statuses?.some(status => status.id === control)).toBe(false);
    owner.gauge = CONFIG.combat.turns.threshold;
    step(state);
    const action = owner.action;
    expect(action).toMatchObject({ state: 'windup', abilityId: 'guardian-strike' });
    if (action?.state !== 'windup') throw new Error('Expected a basic attack');
    step(state, action.impactTick - state.tick - 1);
    expect(owner.cooldowns['guardian-shield']).toBe(2);
    step(state);
    expect(owner.cooldowns['guardian-shield']).toBe(1);
  });

  it('rounds the geared SPD after applying carrier speed modifiers', () => {
    const state = createState(900), hero = state.party[1]!;
    hero.spd = 106;
    addUnitStatus(state, hero, hero, 'spdUp', 2, 0.3, state.tick);
    expect(turnSpd(hero)).toBe(138);
    addUnitStatus(state, state.enemies[0]!, hero, 'spdDown', 2, 0.3, state.tick);
    expect(turnSpd(hero)).toBe(96);
    hero.statuses = hero.statuses?.filter(status => status.id !== 'spdUp');
    expect(turnSpd(hero)).toBe(74);
  });

  it('replays visible frames, headless fast-forward and a saved windup with identical logs and farm evidence', () => {
    const live = createState(975), fast = createState(975);
    for (let i = 0; i < 200 && !fast.party.some(unit => unit.action?.state === 'windup'); i++) step(fast);
    const resumed = load(snapshot(fast));
    step(resumed, 4000 - fast.tick);
    step(fast, 4000 - fast.tick);
    let clock = { accumulatorMs: 0, unsimulatedDebtMs: 0 };
    for (let frame = 1; frame <= 4000; frame++)
      clock = settleVisibleFrame(live, clock, TICK_MS, frame * TICK_MS, false);
    expect(live.events).toEqual(fast.events);
    expect(snapshot(fast)).toBe(snapshot(resumed));
    expect(snapshot(live)).toBe(snapshot(fast));
    expect(offlineFarmContext(live)).toMatchObject({ earned: true });
    expect(offlineFarmContext(live)).toEqual(offlineFarmContext(resumed));
  });

  it('gives every hero its own configured base SPD, with heavy shield tanks slowest', () => {
    const spd = Object.fromEntries(CONFIG.heroes.map(hero => [hero.id, baseHeroSpd(hero.id)]));
    expect(Object.keys(spd).sort()).toEqual(Object.keys(CONFIG.combat.turns.heroSpd).sort());
    expect(spd).toMatchObject({ mk2: 82, hk2: 86, mw2: 90, hk1: 92, wiz: 104, priest: 115, mk1: 116 });
    const tanks = CONFIG.heroes.filter(hero => getPartyHeroDefinition(hero.id).role === 'tank').map(hero => spd[hero.id]!);
    expect(new Set(tanks).size).toBeGreaterThan(1);
    expect(Math.max(...tanks)).toBeLessThan(Math.min(...CONFIG.heroes.filter(hero => getPartyHeroDefinition(hero.id).role === 'support').map(hero => spd[hero.id]!)));
    const state = createState(405);
    for (const unit of state.party) expect(turnSpd(unit)).toBe(baseHeroSpd(unit.sourceId));
  });
});
