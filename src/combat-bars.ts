import { ellipsize } from './text-fit';

export type CountdownUrgency = 'normal' | 'warning' | 'critical';

export interface BarSegments {
  hpPx: number;
  trailPx: number;
  shieldPx: number;
}

export interface BossPlateLayoutInput {
  width: number;
  name: string;
  hpText: string;
  warningText: string;
  timerText: string | null;
  statusWidth: number;
  measureText: (text: string, bold?: boolean) => number;
}

export interface BossPlateLayout {
  plateX: number;
  plateWidth: number;
  nameX: number;
  nameMaxWidth: number;
  nameText: string;
  statusRightX: number;
  statusLeftX: number;
  warningX: number | null;
  warningWidth: number;
  hpX: number;
  hpWidth: number;
  timerX: number | null;
  timerWidth: number;
}

const TRAIL_DURATION_MS = 300;
const TRAIL_MAX_DT_MS = 100;
const TRAIL_EPSILON = 1e-6;

/** Format integer seconds as `M:SS` without locale formatting. */
export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const minutes = Math.floor(whole / 60);
  const remainder = whole % 60;
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

/** Urgency band calibrated for 21–34 s boss encounters. */
export function countdownUrgency(seconds: number): CountdownUrgency {
  const value = Number.isFinite(seconds) ? seconds : 0;
  if (value <= 5) return 'critical';
  if (value <= 10) return 'warning';
  return 'normal';
}

/**
 * Compute pixel widths for active HP, delayed damage trail (to the right of HP),
 * and proportional shield segment (to the right of HP), strictly bounded by `innerWidth`.
 */
export function computeBarSegments(
  hp: number,
  maxHp: number,
  trailHp: number,
  shield: number,
  innerWidth: number,
): BarSegments {
  const width = Math.max(0, Math.floor(innerWidth));
  if (width === 0 || !(maxHp > 0)) return { hpPx: 0, trailPx: 0, shieldPx: 0 };

  const safeHp = Math.max(0, hp);
  const safeShield = Math.max(0, shield);
  const denom = Math.max(maxHp, safeHp + safeShield);
  const safeTrail = Math.max(safeHp, Math.min(denom, trailHp));

  let hpPx = safeHp > 0 ? Math.min(width, Math.max(1, Math.round((width * safeHp) / denom))) : 0;
  let shieldPx = safeShield > 0 ? Math.min(width, Math.max(1, Math.round((width * safeShield) / denom))) : 0;

  if (hpPx + shieldPx > width) {
    if (safeHp > 0 && safeShield > 0 && width >= 2) {
      if (hpPx > shieldPx) hpPx = Math.max(1, width - shieldPx);
      shieldPx = Math.max(0, Math.min(shieldPx, width - hpPx));
      if (hpPx + shieldPx > width) hpPx = Math.max(0, width - shieldPx);
    } else {
      shieldPx = Math.max(0, width - hpPx);
    }
  }

  const trailEndPx = safeTrail > safeHp ? Math.min(width, Math.round((width * safeTrail) / denom)) : hpPx;
  const trailPx = Math.max(0, Math.min(width - hpPx, trailEndPx - hpPx));

  return { hpPx, trailPx, shieldPx };
}

interface TrailEntry {
  trail: number;
  target: number;
  ratePerMs: number;
}

/** Renderer-local delayed damage trail state keyed by unitId. */
export class HpTrailTracker {
  private readonly entries = new Map<string, TrailEntry>();
  private readonly durationMs: number;

  constructor(durationMs = TRAIL_DURATION_MS) {
    this.durationMs = Math.max(1, durationMs);
  }

  reset(): void {
    this.entries.clear();
  }

  prune(livingIds: ReadonlySet<string>): void {
    for (const id of this.entries.keys()) {
      if (!livingIds.has(id)) this.entries.delete(id);
    }
  }

  sample(
    unitId: string,
    hp: number,
    maxHp: number,
    dtMs: number,
    paused: boolean,
    reducedMotion: boolean,
  ): number {
    if (hp <= 0 || !(maxHp > 0)) {
      this.entries.delete(unitId);
      return 0;
    }

    const safeHp = Math.min(maxHp, hp);
    if (reducedMotion) {
      this.entries.set(unitId, { trail: safeHp, target: safeHp, ratePerMs: 0 });
      return safeHp;
    }

    let entry = this.entries.get(unitId);
    if (!entry) {
      entry = { trail: safeHp, target: safeHp, ratePerMs: 0 };
      this.entries.set(unitId, entry);
      return safeHp;
    }

    if (entry.trail > maxHp) entry.trail = maxHp;

    if (safeHp >= entry.trail) {
      entry.trail = safeHp;
      entry.target = safeHp;
      entry.ratePerMs = 0;
      return safeHp;
    }

    if (paused) {
      return entry.trail;
    }

    if (safeHp < entry.target || entry.ratePerMs <= 0) {
      entry.target = safeHp;
      entry.ratePerMs = (entry.trail - safeHp) / this.durationMs;
    } else if (safeHp > entry.target) {
      entry.target = safeHp;
    }

    const clampedDt = Math.max(0, Math.min(TRAIL_MAX_DT_MS, Number.isFinite(dtMs) ? dtMs : 0));
    entry.trail = Math.max(safeHp, entry.trail - entry.ratePerMs * clampedDt);
    if (entry.trail - safeHp <= TRAIL_EPSILON) {
      entry.trail = safeHp;
      entry.ratePerMs = 0;
    }
    return entry.trail;
  }
}

/**
 * Right-to-left non-overlapping layout for the floor-level boss HP plate:
 * `[ellipsized name]   [statusRow]   [warning]   [hp]   [timer]`
 */
export function layoutBossPlate(params: BossPlateLayoutInput): BossPlateLayout {
  const plateX = 4;
  const plateWidth = Math.max(0, params.width - 8);
  const nameX = 10;
  const rightEdge = Math.max(nameX, params.width - 10);
  const gapTimerHp = 10;
  const gapHpWarning = 10;
  const gapStatus = 8;
  const gapName = 8;

  let cursor = rightEdge;
  let timerX: number | null = null;
  let timerWidth = 0;
  if (params.timerText !== null && params.timerText.length > 0) {
    timerWidth = Math.ceil(params.measureText(params.timerText, true));
    timerX = cursor - timerWidth;
    cursor = timerX - gapTimerHp;
  }

  const hpWidth = Math.ceil(params.measureText(params.hpText, false));
  const hpX = cursor - hpWidth;
  cursor = hpX;

  let warningX: number | null = null;
  let warningWidth = 0;
  if (params.warningText.length > 0) {
    warningWidth = Math.ceil(params.measureText(params.warningText, true));
    warningX = cursor - gapHpWarning - warningWidth;
    cursor = warningX;
  }

  const clampedStatusWidth = Math.max(0, Math.ceil(params.statusWidth));
  const statusRightX = cursor - gapStatus;
  const statusLeftX = clampedStatusWidth > 0 ? statusRightX - clampedStatusWidth : statusRightX;
  const nameRightLimit = clampedStatusWidth > 0 ? statusLeftX - gapName : cursor - gapName;
  const nameMaxWidth = Math.max(0, nameRightLimit - nameX);
  const nameText = ellipsize(params.name, nameMaxWidth, value => params.measureText(value, true));

  return {
    plateX,
    plateWidth,
    nameX,
    nameMaxWidth,
    nameText,
    statusRightX,
    statusLeftX,
    warningX,
    warningWidth,
    hpX,
    hpWidth,
    timerX,
    timerWidth,
  };
}
