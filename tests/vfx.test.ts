import { afterEach, describe, expect, it } from 'vitest';
import { createState, snapshot, step } from '../src/core/game';
import { presentationCombatTime } from '../src/core/party-combat';
import { applyOffline } from '../src/core/save';
import {
  advanceLingering, capOneshots, collectCombatVfx, resetVfxCatalog, skillBindingFor,
  vfxPlayback, type VfxInstance,
} from '../src/core/vfx';
import { ANIMATION_TICK_MS } from '../src/core/turn/animation-timing';

afterEach(() => { resetVfxCatalog(); });

const sheet = { key: 'test', frames: 14, frameMs: 60, loop: false, size: [48, 48] as [number, number], pivot: [24, 40] as [number, number], blend: 'lighter' as const };

function hitTicks(state: ReturnType<typeof createState>): number[] {
  return state.events.filter(event => event.data.type === 'hit').map(event => event.combatTick ?? event.tick);
}

describe('vfx playback', () => {
  it('lands impactFrame exactly at castTime and plays the tail without extending the cast', () => {
    const impactFrame = 8, castTimeMs = 400;
    expect(vfxPlayback(sheet, 0, { loop: false, impactFrame, castTimeMs })).toMatchObject({ frame: 0, alpha: 1, done: false });
    expect(vfxPlayback(sheet, castTimeMs, { loop: false, impactFrame, castTimeMs })).toMatchObject({ frame: impactFrame, alpha: 1, done: false });
    expect(vfxPlayback(sheet, castTimeMs - 1, { loop: false, impactFrame, castTimeMs })?.frame).toBeLessThan(impactFrame);
    const post = vfxPlayback(sheet, castTimeMs + sheet.frameMs, { loop: false, impactFrame, castTimeMs });
    expect(post).toMatchObject({ frame: impactFrame + 1, alpha: 1, done: false });
    const lastPost = (sheet.frames - impactFrame - 1) * sheet.frameMs;
    expect(vfxPlayback(sheet, castTimeMs + lastPost + 119, { loop: false, impactFrame, castTimeMs })?.done).toBe(false);
    expect(vfxPlayback(sheet, castTimeMs + lastPost + 120, { loop: false, impactFrame, castTimeMs })).toMatchObject({ done: true, alpha: 0 });
  });

  it('holds frame 0 through the whole cast when impactFrame is 0', () => {
    expect(vfxPlayback(sheet, 0, { loop: false, impactFrame: 0, castTimeMs: 250 })).toMatchObject({ frame: 0, alpha: 1 });
    expect(vfxPlayback(sheet, 250, { loop: false, impactFrame: 0, castTimeMs: 250 })).toMatchObject({ frame: 0, alpha: 1 });
  });

  it('loops auras at native frame timing until the caller stops requesting them', () => {
    const play = vfxPlayback({ frames: 16, frameMs: 50 }, 250, { loop: true, impactFrame: 0, castTimeMs: 0 });
    expect(play).toMatchObject({ frame: 5, alpha: 1, done: false });
  });
});

describe('skill and status bindings', () => {
  it('maps every current hero basic and active, and swaps the priest basic to a heal sheet', () => {
    const basics = ['guardian-strike', 'bruiser-strike', 'melee-cleave-strike', 'wide-cleave-strike', 'duelist-strike', 'ranger-shot', 'long-range-shot', 'priest-heal-or-bolt', 'hex-bolt', 'banner-bolt', 'arcane-bolt'];
    const actives = ['guardian-shield', 'wide-guardian-shield', 'heavy-guardian-shield', 'bruiser-heal', 'bruiser-burst-heal', 'cleave', 'wide-cleave', 'ranged-burst', 'long-range-burst', 'priest-burst-heal', 'weaken', 'defense-break', 'banner-buff', 'fireball', 'wide-fireball', 'focused-burst', 'quick-burst', 'heavy-single-burst'];
    for (const id of [...basics, ...actives]) {
      const binding = skillBindingFor(id);
      expect(binding, id).toBeTruthy();
      expect(binding?.sheet.startsWith('pvfx-'), id).toBe(true);
    }
    expect(skillBindingFor('priest-heal-or-bolt', 'attack')?.sheet).toBe('pvfx-magic-hit');
    expect(skillBindingFor('priest-heal-or-bolt', 'heal')?.sheet).toBe('pvfx-holy-heal');
  });
});

describe('combat collect', () => {
  it('anchors a skill oneshot on the target so impactFrame meets impactTick, then lingers after the action ends', () => {
    const state = createState(91);
    const tank = state.party.find(unit => unit.sourceId === 'mw2')!;
    const enemy = state.enemies[0]!;
    const startTick = 40, impactTick = 50;
    tank.action = { state: 'windup', kind: 'attack', targetId: enemy.id, startTick, impactTick, abilityId: 'guardian-strike' };
    const atImpact = collectCombatVfx(state, impactTick);
    const shot = atImpact.find(inst => inst.kind === 'oneshot' && inst.sheet === 'pvfx-sword-combo');
    expect(shot?.unitId).toBe(enemy.id);
    expect(shot?.frame).toBe(8);
    expect(shot?.castTimeMs).toBe((impactTick - startTick) * ANIMATION_TICK_MS);
    tank.action = { state: 'idle' };
    const lingering = advanceLingering(atImpact, impactTick + 2);
    expect(lingering.some(inst => inst.id === shot?.id && inst.alpha > 0)).toBe(true);
  });

  it('loops a status aura while it is present and drops it on expiry or cleanse', () => {
    const state = createState(91);
    const tank = state.party.find(unit => unit.sourceId === 'mw2')!;
    tank.statuses = [{ id: 'atkUp', sourceId: tank.id, targetId: tank.id, stacks: 1, magnitude: 0.15, turnsLeft: 2, appliedAtTick: 10 }];
    const during = collectCombatVfx(state, 40).filter(inst => inst.kind === 'aura' && inst.unitId === tank.id && inst.sheet === 'pvfx-power-up-aura');
    expect(during).toHaveLength(1);
    expect(during[0]?.loop).toBe(true);
    tank.statuses = [];
    expect(collectCombatVfx(state, 41).some(inst => inst.kind === 'aura' && inst.unitId === tank.id)).toBe(false);
  });

  it('drops the oldest oneshots when the concurrent cap is exceeded', () => {
    const items: VfxInstance[] = Array.from({ length: 5 }, (_, index) => ({
      id: `skill:u:${index}:s`, sheet: 'pvfx-magic-hit', frame: 0, alpha: 1, blend: 'lighter', scale: 1,
      pivot: [24, 24], size: [48, 48], unitId: 't', anchor: 'target', startTick: index, impactTick: index + 4,
      impactFrame: 7, castTimeMs: 200, loop: false, kind: 'oneshot',
    }));
    const kept = capOneshots(items, 3).filter(inst => inst.kind === 'oneshot');
    expect(kept.map(inst => inst.startTick)).toEqual([2, 3, 4]);
  });
});

describe('vfx does not change combat or offline results', () => {
  it('leaves damage ticks and the state snapshot unchanged when collect runs every sim tick', () => {
    const live = createState(91);
    const quiet = createState(91);
    expect(snapshot(live)).toBe(snapshot(quiet));
    for (let i = 0; i < 240; i++) {
      step(live, 1);
      collectCombatVfx(live, presentationCombatTime(live));
      step(quiet, 1);
    }
    expect(snapshot(live)).toBe(snapshot(quiet));
    expect(hitTicks(live)).toEqual(hitTicks(quiet));
    expect(hitTicks(live).length).toBeGreaterThan(0);
  });

  it('leaves offline simulation results identical with or without VFX collection', () => {
    const withVfx = createState(11);
    const without = createState(11);
    step(withVfx, 40);
    step(without, 40);
    collectCombatVfx(withVfx, presentationCombatTime(withVfx));
    const a = applyOffline(withVfx, 120_000);
    const b = applyOffline(without, 120_000);
    expect(snapshot(withVfx)).toBe(snapshot(without));
    expect(a).toEqual(b);
  });
});
