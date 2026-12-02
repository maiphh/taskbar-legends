import { combatTime } from './clock';
import { getPartyEnemyDefinition } from './party-enemies';
import { statusAtkBonus, statusAtkReduction, statusDamageReduction, statusDefReduction, statusSystemOn } from './status-effects';
import { statusCaps } from './turn/statuses';
import type { GameState, PartyEffect, Unit } from './model';

function sourceAlive(state: GameState, sourceId: string): boolean {
  const source = [...state.party, ...state.enemies].find(unit => unit.id === sourceId);
  return Boolean(source && source.hp > 0);
}
export function activePartyEffects(state: GameState, targetId: string): PartyEffect[] {
  const now = combatTime(state), effects = state.partyEffects ?? [];
  return effects.filter(effect => effect.targetId === targetId && (effect.turnsLeft === undefined ? effect.expiresAtTick > now : effect.turnsLeft > 0)
    && (effect.stackPolicy !== 'sourceAura' || sourceAlive(state, effect.sourceId)));
}
export function prunePartyEffects(state: GameState): void {
  const now = combatTime(state);
  state.partyEffects = (state.partyEffects ?? []).filter(effect => (effect.turnsLeft === undefined ? effect.expiresAtTick > now : effect.turnsLeft > 0)
    && (effect.stackPolicy !== 'sourceAura' || sourceAlive(state, effect.sourceId)));
}
export function applyPartyEffect(state: GameState, next: PartyEffect): void {
  const effects = state.partyEffects ?? (state.partyEffects = []);
  const existing = effects.find(effect => effect.targetId === next.targetId && effect.group === next.group);
  if (!existing) { effects.push(next); return; }
  if (next.stackPolicy === 'strongestRefresh') {
    if (next.turnsLeft !== undefined) existing.turnsLeft = Math.max(existing.turnsLeft ?? 0, next.turnsLeft);
    const wasStrongest = next.magnitude >= existing.magnitude;
    existing.magnitude = Math.max(existing.magnitude, next.magnitude);
    existing.expiresAtTick = Math.max(existing.expiresAtTick, next.expiresAtTick);
    existing.appliedAtTick = Math.max(existing.appliedAtTick, next.appliedAtTick);
    if (wasStrongest) existing.sourceId = next.sourceId;
  } else {
    existing.sourceId = next.sourceId; existing.magnitude = next.magnitude;
    existing.appliedAtTick = next.appliedAtTick; existing.expiresAtTick = next.expiresAtTick;
  }
}
function sum(state: GameState, unit: Unit, kind: PartyEffect['kind']): number {
  return activePartyEffects(state, unit.id).filter(effect => effect.kind === kind).reduce((total, effect) => total + effect.magnitude, 0);
}
export function effectiveAttack(state: GameState, unit: Unit): number {
  const caps = statusCaps();
  const statusBonus = statusSystemOn() ? statusAtkBonus(unit) : 0;
  const statusReduction = statusSystemOn() ? statusAtkReduction(unit) : 0;
  const bonus = Math.min(caps.atkUp, sum(state, unit, 'atkBonus') + statusBonus);
  const reduction = Math.min(caps.atkDown, sum(state, unit, 'atkReduction') + statusReduction);
  const enemy = unit.side === 'enemy' ? getPartyEnemyDefinition(unit.sourceId) : undefined;
  const enrage = enemy?.enrage;
  const bossEnraged = Boolean(enrage && (unit.procCounters?.enraged ?? 0) > 0);
  const enrageMult = bossEnraged && enrage ? enrage.atkMult : 1;
  return Math.max(0, unit.atk * (1 + bonus) * (1 - reduction) * enrageMult);
}
export function effectiveDefense(state: GameState, unit: Unit): number {
  const statusReduction = statusSystemOn() ? statusDefReduction(unit) : 0;
  return Math.max(0, unit.def * (1 - Math.min(statusCaps().defDown, sum(state, unit, 'defReduction') + statusReduction)));
}
export function effectiveDamageReduction(state: GameState, unit: Unit): number {
  const statusReduction = statusSystemOn() ? statusDamageReduction(unit) : 0;
  return Math.min(statusCaps().dmgReduction, sum(state, unit, 'damageReduction') + statusReduction);
}
export function effectActive(state: GameState, targetId: string, group: string): boolean {
  return activePartyEffects(state, targetId).some(effect => effect.group === group);
}
