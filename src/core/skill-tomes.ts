import { CONFIG, heroConfig, type Rarity } from '../config';
import { goldChange } from './events';
import type { GameState, RankSkill } from './model';
import { getPartyHeroDefinition } from './party-definitions';

const rules = CONFIG.skillTomes;
export const releaseTomeYield = (rarity: Rarity): number => rules.releaseTomes[rarity];
export const rankPotency = (rank = 0, evolve = 0): number => (rules.ranks[rank - 1]?.potency ?? 1) * (evolve >= 2 ? CONFIG.heroProgression.e2Potency : 1);

/** Scale the signature's existing coefficients. Targeting, cooldown turns and secondary status procs retain their base rules. */
export function rankedActive(id: string, rank = 0, evolve = 0) {
  const base = getPartyHeroDefinition(id).active;
  if (!rank && evolve < 2) return base;
  const active = { ...base }, potency = rankPotency(rank, evolve);
  for (const key of ['coefficient', 'secondaryCoefficient', 'shieldFraction', 'healCoefficient', 'atkReduction', 'defReduction', 'atkBonus'] as const) {
    if (base[key] !== undefined) active[key] = base[key] * potency;
  }
  if (evolve >= 4) {
    const effect = heroConfig(id).evolveE4;
    const key = effect.kind === 'shield' ? 'shieldFraction' : effect.kind;
    if (key === 'cooldownTurns') active.cooldownTurns = Math.max(0, active.cooldownTurns + effect.value);
    else if (key === 'maxSecondaryTargets') active.maxSecondaryTargets = (active.maxSecondaryTargets ?? 0) + effect.value;
    else if (key === 'coefficient' || key === 'secondaryCoefficient' || key === 'shieldFraction' || key === 'healCoefficient' || key === 'atkBonus' || key === 'defReduction')
      active[key] = (active[key] ?? 0) + effect.value;
  }
  return active;
}

export function skillRankReason(state: Pick<GameState, 'roster' | 'materials' | 'gold'>, action: RankSkill): string | undefined {
  const hero = state.roster.find(owned => owned.id === action.heroId);
  if (!hero) return 'Select an owned hero.';
  const rank = hero.skillRank ?? 0;
  const cost = rules.ranks[rank];
  if (!cost) return 'Maximum skill rank reached.';
  if (action.rank !== rank + 1) return 'Review the current skill rank.';
  if (state.materials.tomes < rules.tomesPerRank) return 'Need a Skill Tome.';
  if (state.gold < cost.gold) return `Need ${(cost.gold - state.gold).toLocaleString('en-US')} more gold.`;
}

export function applySkillRank(state: GameState, action: RankSkill): boolean {
  if (skillRankReason(state, action)) return false;
  const hero = state.roster.find(owned => owned.id === action.heroId)!;
  hero.skillRank = action.rank;
  state.materials.tomes -= rules.tomesPerRank;
  goldChange(state, -rules.ranks[action.rank - 1]!.gold, 'skillRank');
  return true;
}
