import { CONFIG } from '../../config';
import { canAct, fillMultiplier, statusDef, type RunningStatus } from './statuses';

export type GaugeUnit = {
  id: string;
  side: 'party' | 'enemy';
  slot: number;
  gauge: number;
  spd: number;
  hp: number;
  statuses: RunningStatus[];
};

const { threshold, fillPerSpd } = CONFIG.combat.turns;

export function gaugeRatio(gauge: number | undefined): number {
  return Math.max(0, Math.min(1, (gauge ?? 0) / threshold));
}

export function effectiveSpd(spd: number, statuses: RunningStatus[]): number {
  return statuses.length ? Math.round(spd * fillMultiplier(statuses)) : spd;
}

export function fillGauges<T extends GaugeUnit>(units: T[]): T[] {
  for (const unit of units) {
    if (unit.hp <= 0) continue;
    const mine = unit.statuses.filter(status => status.targetId === unit.id);
    if (mine.some(status => statusDef(status.id)?.locksGauge)) continue;
    unit.gauge += Math.round(effectiveSpd(unit.spd, mine) * fillPerSpd);
  }
  return units;
}

export function nextActor<T extends GaugeUnit>(units: T[]): T | null {
  const ready = units.filter(unit => unit.hp > 0 && unit.gauge >= threshold);
  if (ready.length === 0) return null;
  ready.sort((a, b) => {
    if (b.gauge !== a.gauge) return b.gauge - a.gauge;
    const speedDifference = effectiveSpd(b.spd, b.statuses) - effectiveSpd(a.spd, a.statuses);
    if (speedDifference) return speedDifference;
    if (a.side !== b.side) return a.side === 'party' ? -1 : 1;
    return a.slot - b.slot;
  });
  return ready[0] ?? null;
}

/** Drain actors already at threshold before advancing another fill step. */
export function advanceTurnMeter<T extends GaugeUnit>(units: T[]): T | null {
  return nextActor(units) ?? nextActor(fillGauges(units));
}

export function spendTurn(unit: GaugeUnit): void {
  unit.gauge = 0;
}

/** Subtract 1 from each positive cooldown unless the unit cannot act and a status freezes cooldowns. */
export function tickCooldowns(cooldowns: Record<string, number>, statuses: RunningStatus[]): Record<string, number> {
  const frozen = !canAct(statuses) && statuses.some(status => statusDef(status.id)?.freezesCooldown);
  if (frozen) return { ...cooldowns };
  const next: Record<string, number> = { ...cooldowns };
  for (const id of Object.keys(next)) {
    const value = next[id] ?? 0;
    if (value > 0) next[id] = value - 1;
  }
  return next;
}
