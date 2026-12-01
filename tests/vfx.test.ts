import { afterEach, describe, expect, it } from 'vitest';
import { createState, snapshot, step } from '../src/core/game';
import { presentationCombatTime } from '../src/core/party-combat';
import { applyOffline } from '../src/core/save';
import {
  advanceLingering, capOneshots, collectCombatVfx, resetVfxCatalog, skillBindingFor, statusBindingFor,
  vfxAttachOrigin, vfxPlayback, type VfxInstance,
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
      pivot: [24, 24], size: [48, 48], unitId: 't', anchor: 'target', slot: 'chest', offsetX: 0, offsetY: 0, startTick: index, impactTick: index + 4,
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

describe('status debuff indicators', () => {
  it('uses distinct head-anchored down-arrows for atkDown and defDown', () => {
    const atk = statusBindingFor('atkDown'), def = statusBindingFor('defDown');
    expect(atk).toMatchObject({ sheet: 'pvfx-atk-down', slot: 'head', loop: true, scale: 1 });
    expect(def).toMatchObject({ sheet: 'pvfx-def-down', slot: 'head', loop: true, scale: 1 });
    expect(atk?.sheet).not.toBe(def?.sheet);
    expect(atk?.sheet).not.toBe('pvfx-doom-mark');
    expect(def?.sheet).not.toBe('pvfx-doom-mark');
    expect((atk?.offsetX ?? 0) < 0).toBe(true);
    expect((def?.offsetX ?? 0) > 0).toBe(true);
    const state = createState(91);
    const enemy = state.enemies[0]!;
    enemy.statuses = [
      { id: 'atkDown', sourceId: 's', targetId: enemy.id, stacks: 1, magnitude: 0.2, turnsLeft: 2, appliedAtTick: 1 },
      { id: 'defDown', sourceId: 's', targetId: enemy.id, stacks: 1, magnitude: 0.2, turnsLeft: 2, appliedAtTick: 1 },
    ];
    const auras = collectCombatVfx(state, 20).filter(inst => inst.kind === 'aura' && inst.unitId === enemy.id);
    expect(auras.map(inst => inst.sheet).sort()).toEqual(['pvfx-atk-down', 'pvfx-def-down']);
    expect(auras.every(inst => inst.slot === 'head')).toBe(true);
    expect(auras.find(inst => inst.sheet === 'pvfx-atk-down')?.offsetX).toBe(atk?.offsetX ?? 0);
    expect(auras.find(inst => inst.sheet === 'pvfx-def-down')?.offsetX).toBe(def?.offsetX ?? 0);
  });
});

describe('vfx attach points', () => {
  const body = { x: 100, baseline: 200, above: 40, below: 0 };
  const sheet = { scale: 1, pivot: [16, 16] as [number, number], size: [32, 32] as [number, number] };

  it('centres hits on the chest, sits wrap auras on the feet, and places head icons above the visible top', () => {
    expect(vfxAttachOrigin(body, 'chest', sheet)).toEqual({ x: 100, y: 200 - 40 * 0.45 });
    expect(vfxAttachOrigin(body, 'feet', sheet)).toEqual({ x: 100, y: 200 });
    // bottom of a 32px sheet with pivot 16 sits 2px above the head
    expect(vfxAttachOrigin(body, 'head', sheet)).toEqual({ x: 100, y: 200 - 40 - 2 - (32 - 16) });
  });

  it('scales the head clearance with the sheet and honors offsets', () => {
    const scaled = { scale: 2, pivot: [16, 16] as [number, number], size: [32, 32] as [number, number], offsetY: 3 };
    expect(vfxAttachOrigin(body, 'head', scaled).y).toBe(200 - 40 - 2 - (32 - 16) * 2 + 3);
    expect(vfxAttachOrigin(body, 'chest', { ...sheet, offsetX: 4 }).x).toBe(104);
  });

  it('keeps head icons below a minY so tall bosses do not hide them under the HUD', () => {
    const boss = { x: 200, baseline: 136, above: 92, below: 2 };
    const arrow = { scale: 1, pivot: [19, 24] as [number, number], size: [39, 29] as [number, number] };
    const unclamped = vfxAttachOrigin(boss, 'head', arrow);
    expect(unclamped.y - 24).toBeLessThan(33);
    const clamped = vfxAttachOrigin(boss, 'head', { ...arrow, minY: 33 });
    expect(clamped.y - 24).toBe(33);
    expect(clamped.y).toBeGreaterThan(unclamped.y);
  });

  it('uses the chest slot on strike skills and the feet slot on wrap auras', () => {
    expect(skillBindingFor('guardian-strike')?.slot).toBe('chest');
    expect(skillBindingFor('fireball')?.slot).toBe('chest');
    expect(skillBindingFor('guardian-shield')?.slot).toBe('feet');
    expect(skillBindingFor('priest-heal-or-bolt', 'heal')?.slot).toBe('feet');
    expect(statusBindingFor('shield')?.slot).toBe('feet');
    expect(statusBindingFor('stun')?.slot).toBe('head');
  });
});
