import { CONFIG } from '../config';
import { rankedActive } from '../core/skill-tomes';

const percent = (value: number) => `${Number((value * 100).toFixed(2))}%`;

/** Preview the same coefficients used at impact, including a signature's secondary hit or heal. */
export function skillEffects(heroId: string, rank: number) {
  const ability = rankedActive(heroId, rank);
  const next = rank < CONFIG.skillTomes.ranks.length ? rankedActive(heroId, rank + 1) : undefined;
  const fields = [
    ['coefficient', 'Hit · ATK'], ['secondaryCoefficient', 'Splash · ATK'], ['shieldFraction', 'Shield · max HP'],
    ['healCoefficient', ability.kind === 'burstHeal' ? 'Heal · ATK' : 'Heal · max HP'],
    ['atkBonus', 'Ally ATK bonus'], ['atkReduction', 'Enemy ATK reduction'], ['defReduction', 'Enemy DEF reduction'],
  ] as const;
  return fields.flatMap(([key, label]) => {
    const before = ability[key], after = next?.[key];
    return before === undefined ? [] : [{ label, before: percent(before), after: after === undefined ? null : percent(after) }];
  });
}
