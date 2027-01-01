/** Presentation layout for floating combat numbers. Pure; no RNG, no combat state. */

import { combatLabelKind, type CombatLabelGroup } from './damage-labels';

export const POPUP_MAX_PER_TARGET = 5;
export const CRIT_SCALE_PEAK = 1.8;
export const CRIT_SCALE_SETTLE = 1.25;
export const CRIT_SCALE_IN_MS = 45;
export const CRIT_SCALE_SETTLE_MS = 200;
export const CRIT_FLASH_MS = 70;
export const CRIT_SHAKE_PX = 3;
export const CRIT_SHAKE_MS = 80;
export const CRIT_OUTLINE_PX = 3;
export const CRIT_SHADOW_PX = 2;
export const CRIT_HOLD_MULTIPLIER = 1.85;
export const CRIT_ARC_PX = 7;
export const CRIT_HEAD_GAP = 5;
export const POPUP_MIN_Y = 36;
export const NORMAL_OUTLINE_PX = 1;

export type PopupAnchor = { x: number; headTop: number };
export type PopupField = { x: number; width: number; minY: number; maxY: number };
export type PopupBounds = { left: number; top: number; right: number; bottom: number };

export type LaidOutPopup = {
  key: string;
  targetId: string;
  crit: boolean;
  heal: boolean;
  dot: boolean;
  shield: boolean;
  side?: 'hero' | 'enemy';
  amount: number;
  label: string;
  x: number;
  y: number;
  width: number;
  size: number;
  scale: number;
  alpha: number;
  flash: number;
  shakeX: number;
  outline: number;
  shadow: number;
  bounds: PopupBounds;
};

export type LayoutCombatPopupsInput = {
  groups: readonly CombatLabelGroup[];
  clock: number;
  normalLifetime: number;
  measure: (label: string, size: number, bold: boolean) => number;
  anchors: ReadonlyMap<string, PopupAnchor>;
  field: PopupField;
  bodyPx: number;
  critFontPx: number;
  critSuffix: string;
  risePx: number;
  tickMs: number;
  reducedMotion: boolean;
};

function hashJitter(targetId: string, tick: number): number {
  let hash = 0;
  const text = `${targetId}:${tick}`;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 33 + text.charCodeAt(i)) | 0;
  return (Math.abs(hash) % 5) - 2;
}

function easeOut(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - (1 - x) * (1 - x);
}

export function critScale(ageMs: number, reducedMotion: boolean): number {
  if (reducedMotion) return CRIT_SCALE_SETTLE;
  if (ageMs <= 0) return 0.7;
  if (ageMs < CRIT_SCALE_IN_MS) return 0.7 + (CRIT_SCALE_PEAK - 0.7) * easeOut(ageMs / CRIT_SCALE_IN_MS);
  if (ageMs < CRIT_SCALE_SETTLE_MS) {
    const t = (ageMs - CRIT_SCALE_IN_MS) / (CRIT_SCALE_SETTLE_MS - CRIT_SCALE_IN_MS);
    return CRIT_SCALE_PEAK + (CRIT_SCALE_SETTLE - CRIT_SCALE_PEAK) * easeOut(t);
  }
  return CRIT_SCALE_SETTLE;
}

export function popupBounds(x: number, y: number, width: number, size: number, scale: number, outline: number, shadow = 0): PopupBounds {
  const footX = x + width / 2, footY = y + size;
  const w = width * scale, h = size * scale;
  return {
    left: footX - w / 2 - outline,
    top: footY - h - outline,
    right: footX + w / 2 + outline,
    bottom: footY + outline + shadow,
  };
}

export function boundsOverlap(a: PopupBounds, b: PopupBounds): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function alphaFor(age: number, life: number, earlyFade: boolean): number {
  if (life <= 0 || age >= life) return 0;
  const start = earlyFade ? 0.4 : 0.72;
  const t = age / life;
  if (t <= start) return 1;
  return Math.max(0, 1 - (t - start) / (1 - start));
}

function pickVisible(groups: readonly CombatLabelGroup[], clock: number, critLife: number, normalLife: number): CombatLabelGroup[] {
  const byTarget = new Map<string, CombatLabelGroup[]>();
  for (const group of groups) {
    const life = group.crit ? critLife : normalLife;
    if (clock - group.tick > life) continue;
    const list = byTarget.get(group.targetId) ?? [];
    list.push(group);
    byTarget.set(group.targetId, list);
  }
  const picked: CombatLabelGroup[] = [];
  for (const list of byTarget.values()) {
    list.sort((a, b) => Number(b.crit) - Number(a.crit) || b.tick - a.tick);
    picked.push(...list.slice(0, POPUP_MAX_PER_TARGET));
  }
  return picked;
}

function slotHeight(size: number, scale: number, outline: number, shadow: number): number {
  return Math.ceil(size * scale + outline * 2 + shadow + 2);
}

export function layoutCombatPopups(input: LayoutCombatPopupsInput): LaidOutPopup[] {
  const critLife = input.normalLifetime * CRIT_HOLD_MULTIPLIER;
  const visible = pickVisible(input.groups, input.clock, critLife, input.normalLifetime);
  const oldestByTarget = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const group of visible) {
    counts.set(group.targetId, (counts.get(group.targetId) ?? 0) + 1);
    const prev = oldestByTarget.get(group.targetId);
    if (prev === undefined || group.tick < prev) oldestByTarget.set(group.targetId, group.tick);
  }

  const critIndex = new Map<string, number>();
  const normalIndex = new Map<string, number>();
  const laid: LaidOutPopup[] = [];

  const ordered = [...visible].sort((a, b) => Number(b.crit) - Number(a.crit) || b.tick - a.tick);
  for (const group of ordered) {
    const anchor = input.anchors.get(group.targetId);
    if (!anchor) continue;
    const age = Math.max(0, input.clock - group.tick);
    const life = group.crit ? critLife : input.normalLifetime;
    const ageMs = age * input.tickMs;
    const kind = combatLabelKind(group);
    const label = group.shield
      ? `BLK ${group.amount}`
      : `${group.heal ? '+' : '-'}${group.amount}${group.crit ? input.critSuffix : ''}`;
    const size = group.crit ? input.critFontPx : input.bodyPx;
    const width = Math.max(1, input.measure(label, size, true));
    const scale = group.crit ? critScale(ageMs, input.reducedMotion) : 1;
    const outline = group.crit ? CRIT_OUTLINE_PX : NORMAL_OUTLINE_PX;
    const shadow = group.crit ? CRIT_SHADOW_PX : 0;
    const lane = group.crit ? critIndex : normalIndex;
    const index = lane.get(group.targetId) ?? 0;
    lane.set(group.targetId, index + 1);
    const side = index % 2 === 0 ? 1 : -1;
    const jitter = hashJitter(group.targetId, group.tick);
    const t = Math.max(0, Math.min(1, age / Math.max(1, life)));
    const rise = Math.round((group.crit ? input.risePx * 1.1 : input.risePx) * easeOut(t));
    const slot = slotHeight(size, group.crit ? (input.reducedMotion ? CRIT_SCALE_SETTLE : CRIT_SCALE_PEAK) : 1, outline, shadow);
    const staggerX = (group.crit ? 8 : 6) + index * 5 + Math.round(CRIT_ARC_PX * t) + jitter;
    const origin = group.crit ? anchor.headTop - CRIT_HEAD_GAP : anchor.headTop - 2;
    const foot = origin - rise - index * slot;
    let y = Math.round(foot - size);
    let x = Math.round(anchor.x - width / 2 + side * staggerX);
    const minY = Math.max(input.field.minY, POPUP_MIN_Y);
    if (y < minY) y = minY;
    const maxFoot = input.field.maxY;
    if (y + size > maxFoot) y = Math.round(maxFoot - size);
    x = Math.max(input.field.x + 2, Math.min(input.field.x + input.field.width - Math.ceil(width * scale) - 2, x));
    const early = counts.get(group.targetId) === POPUP_MAX_PER_TARGET && group.tick === oldestByTarget.get(group.targetId);
    const shakeX = group.crit && !input.reducedMotion && ageMs < CRIT_SHAKE_MS
      ? Math.round(Math.sin((group.tick + age * 3) * 1.7) * CRIT_SHAKE_PX * (1 - ageMs / CRIT_SHAKE_MS))
      : 0;
    const flash = group.crit && !input.reducedMotion ? Math.max(0, 1 - ageMs / CRIT_FLASH_MS) : 0;
    const bounds = popupBounds(x + shakeX, y, width, size, scale, outline, shadow);
    laid.push({
      key: `${group.key}:${kind}`, targetId: group.targetId, crit: group.crit, heal: group.heal, dot: group.dot, shield: group.shield,
      ...(group.side ? { side: group.side } : {}), amount: group.amount, label, x: x + shakeX, y, width, size,
      scale, alpha: alphaFor(age, life, early), flash, shakeX, outline, shadow, bounds,
    });
  }

  resolveOverlaps(laid, input.field, Math.max(input.field.minY, POPUP_MIN_Y));
  return laid;
}

function refreshBounds(popup: LaidOutPopup): void {
  popup.bounds = popupBounds(popup.x, popup.y, popup.width, popup.size, popup.scale, popup.outline, popup.shadow);
}

function resolveOverlaps(popups: LaidOutPopup[], field: PopupField, minY: number): void {
  const byTarget = new Map<string, LaidOutPopup[]>();
  for (const popup of popups) {
    const list = byTarget.get(popup.targetId) ?? [];
    list.push(popup);
    byTarget.set(popup.targetId, list);
  }
  const clampX = (popup: LaidOutPopup, x: number): number => (
    Math.max(field.x + 2, Math.min(field.x + field.width - Math.ceil(popup.width * popup.scale) - 2, x))
  );
  const hitsAny = (popup: LaidOutPopup, placed: readonly LaidOutPopup[]): boolean => {
    refreshBounds(popup);
    return placed.some(other => boundsOverlap(popup.bounds, other.bounds));
  };
  for (const list of byTarget.values()) {
    list.sort((a, b) => Number(b.crit) - Number(a.crit) || b.bounds.bottom - a.bounds.bottom);
    const placed: LaidOutPopup[] = [];
    for (const popup of list) {
      if (!hitsAny(popup, placed)) { placed.push(popup); continue; }
      const span = Math.ceil((popup.bounds.right - popup.bounds.left) + 2);
      const originX = popup.x, originY = popup.y;
      let found = false;
      for (const row of [0, 6, 12, 18, 24, 30, 36, 42, 48, 54]) {
        for (const col of [1, -1, 2, -2, 3, -3, 4, -4, 0]) {
          popup.x = clampX(popup, originX + col * span);
          popup.y = Math.max(minY, originY - row);
          if (!hitsAny(popup, placed)) { found = true; break; }
        }
        if (found) break;
      }
      if (!found) {
        const last = placed[placed.length - 1]!;
        popup.y = minY;
        popup.x = clampX(popup, Math.round(last.bounds.right + 2));
        if (hitsAny(popup, placed)) {
          popup.x = clampX(popup, Math.round(last.bounds.left - (popup.bounds.right - popup.bounds.left) - 2));
          refreshBounds(popup);
        }
      }
      placed.push(popup);
    }
  }
}
