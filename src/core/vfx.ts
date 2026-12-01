import type { VfxAnchor, VfxSkillBinding, VfxSlot, VfxStatusBinding } from '../config';
import { vfxConfig } from '../config';
import catalogJson from '../vfx-catalog.json';
import type { GameState, Unit } from './model';
import { ANIMATION_TICK_MS } from './turn/animation-timing';

export type VfxSheetInfo = {
  key: string;
  sourceId?: string;
  frames: number;
  frameMs: number;
  loop: boolean;
  size: [number, number];
  pivot: [number, number];
  blend: 'lighter' | 'source-over';
};

export type VfxPlayback = { frame: number; alpha: number; done: boolean };

export type VfxInstance = {
  id: string;
  sheet: string;
  frame: number;
  alpha: number;
  blend: 'lighter' | 'source-over';
  scale: number;
  pivot: [number, number];
  size: [number, number];
  unitId: string;
  anchor: VfxAnchor;
  slot: VfxSlot;
  offsetX: number;
  offsetY: number;
  startTick: number;
  impactTick: number;
  impactFrame: number;
  castTimeMs: number;
  loop: boolean;
  kind: 'oneshot' | 'aura';
};

const FADE_MS = 120;

const defaultCatalog: Record<string, VfxSheetInfo> = Object.fromEntries(
  (catalogJson.sheets as VfxSheetInfo[]).map(sheet => [sheet.key, sheet]),
);

let catalogOverride: Record<string, VfxSheetInfo> | null = null;

export function loadVfxCatalog(sheets?: VfxSheetInfo[]): Record<string, VfxSheetInfo> {
  if (sheets) {
    catalogOverride = Object.fromEntries(sheets.map(sheet => [sheet.key, sheet]));
    return catalogOverride;
  }
  return catalogOverride ?? defaultCatalog;
}

export function resetVfxCatalog(): void { catalogOverride = null; }

export const VFX_FADE_MS = FADE_MS;

export type VfxBodyBox = { x: number; baseline: number; above: number; below: number };
export const VFX_HEAD_GAP = 2;
export const VFX_CHEST_RATIO = 0.45;

/** Resolve where a sheet's pivot sits on a unit, using the sprite's visible body box. */
export function resolveVfxSlot(binding: { slot?: VfxSlot; anchor?: VfxAnchor; loop?: boolean }, kind: 'oneshot' | 'aura'): VfxSlot {
  if (binding.slot) return binding.slot;
  if (binding.anchor === 'head') return 'head';
  if (kind === 'aura' || binding.loop) return 'feet';
  return 'chest';
}

/**
 * Origin for `dest = origin - pivot * scale`.
 * - chest: pivot is centred on the visible torso
 * - feet: pivot sits on the baseline (ground rings and bottom-pivoted wrap auras)
 * - head: the bottom of the sheet sits a few pixels above the visible top
 */
export function vfxAttachOrigin(
  body: VfxBodyBox,
  slot: VfxSlot,
  opts: { scale: number; pivot: [number, number]; size: [number, number]; offsetX?: number; offsetY?: number; minY?: number },
): { x: number; y: number } {
  const x = body.x + (opts.offsetX ?? 0);
  const offsetY = opts.offsetY ?? 0;
  let y: number;
  if (slot === 'feet') y = body.baseline + offsetY;
  else if (slot === 'chest') y = body.baseline - body.above * VFX_CHEST_RATIO + offsetY;
  else {
    const visibleTop = body.baseline - body.above;
    const belowPivot = (opts.size[1] - opts.pivot[1]) * opts.scale;
    y = visibleTop - VFX_HEAD_GAP - belowPivot + offsetY;
  }
  // Keep the sheet in the visible lane so tall/boss units don't hide head icons under the HUD.
  if (opts.minY !== undefined) {
    const sheetTop = y - opts.pivot[1] * opts.scale;
    if (sheetTop < opts.minY) y += opts.minY - sheetTop;
  }
  return { x, y };
}


/**
 * Scale pre-impact frames so `impactFrame` is showing at `castTimeMs`.
 * Post-impact frames play at the sheet's native frameMs and then fade.
 * Looping auras ignore cast time and cycle at native speed.
 */
export function vfxPlayback(
  sheet: Pick<VfxSheetInfo, 'frames' | 'frameMs'>,
  elapsedMs: number,
  opts: { loop: boolean; impactFrame: number; castTimeMs: number },
): VfxPlayback | null {
  if (elapsedMs < 0) return null;
  if (opts.loop) {
    return { frame: Math.floor(elapsedMs / sheet.frameMs) % sheet.frames, alpha: 1, done: false };
  }
  const impact = Math.min(Math.max(0, opts.impactFrame), Math.max(0, sheet.frames - 1));
  const castTimeMs = Math.max(0, opts.castTimeMs);
  if (elapsedMs <= castTimeMs) {
    if (impact <= 0) return { frame: 0, alpha: 1, done: false };
    const frame = Math.min(impact, Math.floor((elapsedMs * impact) / castTimeMs));
    return { frame, alpha: 1, done: false };
  }
  const after = elapsedMs - castTimeMs;
  const postCount = Math.max(0, sheet.frames - impact - 1);
  if (postCount === 0) {
    if (after >= FADE_MS) return { frame: impact, alpha: 0, done: true };
    return { frame: impact, alpha: 1 - after / FADE_MS, done: false };
  }
  const frameOffset = Math.max(0, Math.ceil(after / sheet.frameMs) - 1);
  if (frameOffset < postCount) return { frame: impact + 1 + frameOffset, alpha: 1, done: false };
  const fadeT = after - postCount * sheet.frameMs;
  if (fadeT >= FADE_MS) return { frame: sheet.frames - 1, alpha: 0, done: true };
  return { frame: sheet.frames - 1, alpha: 1 - fadeT / FADE_MS, done: false };
}

export function skillBindingFor(abilityId: string | undefined, kind?: 'attack' | 'heal'): VfxSkillBinding | null {
  const skills = vfxConfig()?.skills;
  if (!skills || !abilityId) return null;
  const entry = skills[abilityId];
  if (!entry) return null;
  if (kind === 'heal' && entry.heal) return { ...entry, ...entry.heal, heal: undefined };
  return entry;
}

export function statusBindingFor(statusId: string): VfxStatusBinding | null {
  return vfxConfig()?.statuses[statusId] ?? null;
}

function sheetOf(key: string): VfxSheetInfo | null {
  return loadVfxCatalog()[key] ?? null;
}

function oneshotId(unitId: string, startTick: number, sheet: string): string {
  return `skill:${unitId}:${startTick}:${sheet}`;
}

function auraId(unitId: string, statusId: string): string {
  return `aura:${unitId}:${statusId}`;
}

type ActionView = {
  unit: Unit;
  targetId?: string;
  abilityId?: string;
  kind?: 'attack' | 'heal';
  startTick: number;
  impactTick: number;
};

function specialAbilityId(special: NonNullable<Unit['specialAction']>): string | undefined {
  if ('abilityId' in special && typeof special.abilityId === 'string') return special.abilityId;
  if (special.state === 'assassinMark' || special.state === 'assassinDash') return 'assassin-leap';
  return undefined;
}

function currentActions(state: GameState): ActionView[] {
  const actions: ActionView[] = [];
  for (const unit of [...state.party, ...state.enemies]) {
    const action = unit.action;
    if ((action?.state === 'windup' || action?.state === 'recovery') && typeof action.startTick === 'number' && typeof action.impactTick === 'number') {
      actions.push({
        unit,
        targetId: action.targetId,
        abilityId: action.abilityId,
        kind: action.kind,
        startTick: action.startTick,
        impactTick: action.impactTick,
      });
    }
    const special = unit.specialAction;
    if (!special || !('startTick' in special) || !('impactTick' in special)) continue;
    const abilityId = specialAbilityId(special);
    if (!abilityId) continue;
    actions.push({
      unit,
      targetId: 'targetId' in special ? special.targetId : undefined,
      abilityId,
      kind: 'attack',
      startTick: special.startTick,
      impactTick: special.impactTick,
    });
  }
  return actions;
}

function instanceFromBinding(
  binding: VfxSkillBinding | VfxStatusBinding,
  args: { id: string; unitId: string; startTick: number; nowTick: number; kind: 'oneshot' | 'aura'; impactTick?: number; loop: boolean },
): VfxInstance | null {
  const sheet = sheetOf(binding.sheet);
  if (!sheet) return null;
  const loop = args.loop || binding.loop === true || (args.kind === 'aura' && sheet.loop);
  const elapsedMs = (args.nowTick - args.startTick) * ANIMATION_TICK_MS;
  const defaultCast = Math.max(0, ((args.impactTick ?? args.startTick) - args.startTick) * ANIMATION_TICK_MS);
  const overrideTicks = !loop && 'castTimeTicks' in binding ? binding.castTimeTicks : undefined;
  const castTimeMs = overrideTicks !== undefined ? overrideTicks * ANIMATION_TICK_MS : defaultCast;
  const impactFrame = 'impactFrame' in binding && binding.impactFrame !== undefined ? binding.impactFrame : Math.floor(sheet.frames / 2);
  const play = vfxPlayback(sheet, elapsedMs, { loop, impactFrame, castTimeMs });
  if (!play || play.done) return null;
  return {
    id: args.id,
    sheet: sheet.key,
    frame: play.frame,
    alpha: play.alpha,
    blend: binding.blend ?? sheet.blend,
    scale: binding.scale ?? 1,
    pivot: sheet.pivot,
    size: sheet.size,
    unitId: args.unitId,
    anchor: binding.anchor === 'head' ? 'caster' : (binding.anchor ?? (args.kind === 'aura' ? 'caster' : 'target')),
    slot: resolveVfxSlot(binding, args.kind),
    offsetX: binding.offsetX ?? 0,
    offsetY: binding.offsetY ?? 0,
    startTick: args.startTick,
    impactTick: args.impactTick ?? args.startTick,
    impactFrame,
    castTimeMs,
    loop,
    kind: args.kind,
  };
}

/** Presentation-only. Does not mutate `state`. Offline/headless callers can skip this entirely. */
export function collectCombatVfx(state: GameState, nowTick: number, cap?: number): VfxInstance[] {
  const config = vfxConfig();
  if (!config || config.enabled === false) return [];
  const oneshots: VfxInstance[] = [];
  const auras: VfxInstance[] = [];

  for (const action of currentActions(state)) {
    const binding = skillBindingFor(action.abilityId, action.kind);
    if (!binding) continue;
    const anchor = binding.anchor ?? 'target';
    const anchorUnitId = anchor === 'caster' ? action.unit.id : (action.targetId ?? action.unit.id);
    const inst = instanceFromBinding(binding, {
      id: oneshotId(action.unit.id, action.startTick, binding.sheet),
      unitId: anchorUnitId,
      startTick: action.startTick,
      impactTick: action.impactTick,
      nowTick,
      kind: 'oneshot',
      loop: false,
    });
    if (inst) oneshots.push(inst);
  }

  for (const unit of [...state.party, ...state.enemies]) {
    if (unit.hp <= 0) continue;
    for (const status of unit.statuses ?? []) {
      if (status.targetId && status.targetId !== unit.id) continue;
      const binding = statusBindingFor(status.id);
      if (!binding) continue;
      const inst = instanceFromBinding(binding, {
        id: auraId(unit.id, status.id),
        unitId: unit.id,
        startTick: status.appliedAtTick ?? 0,
        nowTick,
        kind: 'aura',
        loop: true,
      });
      if (inst) auras.push(inst);
    }
  }

  return [...capOneshots(oneshots, cap ?? config.cap), ...auras];
}

/** Replay lingering oneshots after the owning action has left the unit (post-impact fade). */
export function advanceLingering(previous: VfxInstance[], nowTick: number): VfxInstance[] {
  const kept: VfxInstance[] = [];
  for (const inst of previous) {
    if (inst.kind !== 'oneshot') continue;
    const sheet = sheetOf(inst.sheet);
    if (!sheet) continue;
    const play = vfxPlayback(sheet, (nowTick - inst.startTick) * ANIMATION_TICK_MS, {
      loop: false,
      impactFrame: inst.impactFrame,
      castTimeMs: inst.castTimeMs,
    });
    if (!play || play.done) continue;
    kept.push({ ...inst, frame: play.frame, alpha: play.alpha });
  }
  return kept;
}

export function mergeOneshots(live: VfxInstance[], lingering: VfxInstance[], cap: number): VfxInstance[] {
  const byId = new Map<string, VfxInstance>();
  for (const inst of lingering) if (inst.kind === 'oneshot') byId.set(inst.id, inst);
  for (const inst of live) if (inst.kind === 'oneshot') byId.set(inst.id, inst);
  return capOneshots([...byId.values()], cap);
}

/** Oldest oneshots dropped first when the cap is exceeded. Auras are not capped. */
export function capOneshots(instances: VfxInstance[], cap: number): VfxInstance[] {
  const oneshots = instances.filter(inst => inst.kind === 'oneshot').sort((a, b) => a.startTick - b.startTick || a.id.localeCompare(b.id));
  const auras = instances.filter(inst => inst.kind === 'aura');
  const kept = oneshots.length > cap ? oneshots.slice(oneshots.length - cap) : oneshots;
  return [...kept, ...auras];
}
