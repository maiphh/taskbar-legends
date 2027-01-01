import { CONFIG, heroConfig } from '../config';
import { getPartyHeroDefinition } from '../core/party-definitions';
import { evolveStatusMagnitude, rankedActive, rankPotency } from '../core/skill-tomes';
import type { StatusGlyphId } from '../core/status-icons';
import { statusGlyphSvg, type StatusChipIconId } from './status-chip-svg';

export { statusGlyphSvg, type StatusChipIconId };

export type EvolveBoostTag = 'E2' | 'E4' | 'E2+E4';

export type SkillEffectRow = {
  label: string;
  before: string;
  after: string | null;
  evolveBoost?: EvolveBoostTag;
};

export type SkillStatusChip = {
  id: StatusChipIconId;
  label: string;
  summary: string;
  detail: string;
  tone: 'buff' | 'debuff' | 'control';
  magnitude?: number;
  turns?: number;
  scales: boolean;
};

export type HeroKitMilestone = {
  rank: 2 | 4;
  label: 'E2' | 'E4';
  text: string;
  unlocked: boolean;
};

export type HeroKitSummary = {
  signature: { name: string; description: string };
  basic: { name: string; summary: string };
  passive: { name: string; summary: string };
  milestones: readonly HeroKitMilestone[];
  strength: string;
  weakness: string;
};

const ACTIVE_NAMES: Readonly<Record<string, string>> = {
  mw2: 'Guardian Shield',
  hk1: 'Second Wind',
  mw1: 'Cleave',
  hu1: 'Piercing Shot',
  priest: 'Restoration',
  ew1: 'Withering Hex',
  mk1: 'Rally',
  wiz: 'Fireball',
  mw3: 'Wide Cleave',
  mh1: 'Focused Burst',
  mh2: 'Quick Burst',
  hu2: 'Long Shot',
  hk2: 'Bulwark',
  fw: 'Blood Strike',
  ew2: 'Inferno',
  mk2: 'Iron Wall',
  mh3: 'Execution',
  ew3: 'Armor Break',
};

const BASIC_NAMES: Readonly<Record<string, string>> = {
  'guardian-strike': 'Guardian Strike',
  'bruiser-strike': 'Brute Strike',
  'melee-cleave-strike': 'Cleave',
  'ranger-shot': 'Ranger Shot',
  'priest-heal-or-bolt': 'Prayer',
  'hex-bolt': 'Hex Bolt',
  'banner-bolt': 'Banner Bolt',
  'arcane-bolt': 'Arcane Bolt',
  'wide-cleave-strike': 'Wide Cleave',
  'duelist-strike': 'Duelist Strike',
  'long-range-shot': 'Long Shot',
};

const PASSIVE_NAMES: Readonly<Record<string, string>> = {
  intercept: 'Frontline Guard',
  fourthSelfHeal: 'Fourth Strike Heal',
  sameTargetRamp: 'Focused Assault',
  fourthBonus: 'Fourth Shot',
  healGuard: 'Heal Guard',
  firstWeakenShield: 'Opening Ward',
  livingAura: 'Living Banner',
  thirdSplash: 'Third Shot Splash',
  fourthGuard: 'Fourth Hit Guard',
};

const percent = (value: number): string => `${Number((value * 100).toFixed(2))}%`;
const turnsText = (count: number): string => `${count} ${count === 1 ? 'turn' : 'turns'}`;
const foesText = (count: number): string => `${count} ${count === 1 ? 'foe' : 'foes'}`;
const changed = (a: number | undefined, b: number | undefined): boolean => Math.abs((a ?? 0) - (b ?? 0)) > 1e-9;

function boostTag(
  evolve: number,
  atE0: number | undefined,
  atE2: number | undefined,
  atCurrent: number | undefined,
): EvolveBoostTag | undefined {
  const hasE2 = evolve >= 2 && changed(atE2, atE0);
  const hasE4 = evolve >= 4 && changed(atCurrent, atE2);
  if (hasE2 && hasE4) return 'E2+E4';
  if (hasE4) return 'E4';
  if (hasE2) return 'E2';
  return undefined;
}

export function activeSkillName(id: string): string {
  return ACTIVE_NAMES[id] ?? 'Signature Skill';
}

/** Preview the same coefficients used at impact, including E2/E4 evolution scaling, cleave targets, and cooldown. */
export function skillEffects(heroId: string, rank: number, evolve = 0): SkillEffectRow[] {
  const ability = rankedActive(heroId, rank, evolve);
  const next = rank < CONFIG.skillTomes.ranks.length ? rankedActive(heroId, rank + 1, evolve) : undefined;
  const e0 = rankedActive(heroId, rank, 0);
  const e2 = rankedActive(heroId, rank, Math.min(evolve, 2));

  const fields = [
    ['coefficient', 'Hit · ATK'],
    ['secondaryCoefficient', 'Splash · ATK'],
    ['shieldFraction', 'Shield · max HP'],
    ['healCoefficient', ability.kind === 'burstHeal' ? 'Heal · ATK' : 'Heal · max HP'],
    ['atkBonus', 'Ally ATK bonus'],
    ['atkReduction', 'Enemy ATK reduction'],
    ['defReduction', 'Enemy DEF reduction'],
  ] as const;

  const rows: SkillEffectRow[] = fields.flatMap(([key, label]) => {
    const before = ability[key];
    const after = next?.[key];
    if (before === undefined) return [];
    const evolveBoost = boostTag(evolve, e0[key], e2[key], before);
    return [{
      label,
      before: percent(before),
      after: after === undefined ? null : percent(after),
      ...(evolveBoost ? { evolveBoost } : {}),
    }];
  });

  if (ability.maxSecondaryTargets !== undefined) {
    const evolveBoost = boostTag(evolve, e0.maxSecondaryTargets, e2.maxSecondaryTargets, ability.maxSecondaryTargets);
    rows.push({
      label: 'Splash targets',
      before: foesText(ability.maxSecondaryTargets),
      after: null,
      ...(evolveBoost ? { evolveBoost } : {}),
    });
  }

  const cdBoost = boostTag(evolve, e0.cooldownTurns, e2.cooldownTurns, ability.cooldownTurns);
  rows.push({
    label: 'Cooldown',
    before: turnsText(ability.cooldownTurns),
    after: null,
    ...(cdBoost ? { evolveBoost: cdBoost } : {}),
  });

  return rows;
}

/** Structured pixel status chips for every buff, debuff, control, shield, or cleanse applied by a hero's Signature. */
export function skillStatusChips(heroId: string, rank: number, evolve = 0): SkillStatusChip[] {
  const ability = rankedActive(heroId, rank, evolve);
  const chips: SkillStatusChip[] = [];

  if (ability.kind === 'shield' && ability.shieldFraction !== undefined) {
    const turns = ability.durationTurns ?? CONFIG.combat.turns.shieldDurationTurns;
    const pct = percent(ability.shieldFraction);
    chips.push({
      id: 'shield',
      label: `Shield ${pct}`,
      summary: `${pct} max HP · ${turns}t`,
      detail: `Grants a self-shield for ${pct} max HP (${turnsText(turns)}). Scales with Skill Tomes and Evolution.`,
      tone: 'buff',
      magnitude: ability.shieldFraction,
      turns,
      scales: true,
    });
  }

  const statusConfig = CONFIG.statusEffects;
  const cleanseRule = statusConfig?.cleanse[ability.id];
  if (cleanseRule && cleanseRule.count > 0) {
    const countLabel = cleanseRule.count === 1 ? '1 debuff' : `${cleanseRule.count} debuffs`;
    chips.push({
      id: 'cleanse',
      label: 'Cleanse',
      summary: `Removes ${countLabel}`,
      detail: `Removes ${countLabel} on heal (prioritizes Stun, Bleed, Slow, DEF Down, ATK Down).`,
      tone: 'buff',
      scales: false,
    });
  }

  const rawSpecs = statusConfig?.apply.heroes[ability.id] ?? [];
  // Present ATK Up ahead of SPD Up on Rally so primary scaling stat leads.
  const specs = ability.id === 'banner-buff'
    ? [...rawSpecs].sort((a, b) => (a.status === 'atkUp' ? -1 : b.status === 'atkUp' ? 1 : 0))
    : rawSpecs;

  const isScalingSupport = ability.kind === 'buff' || ability.kind === 'weaken';
  const potency = isScalingSupport ? rankPotency(rank, evolve) : 1;
  const bonusMap = isScalingSupport ? evolveStatusMagnitude(heroId, evolve) : {};

  for (const spec of specs) {
    const id = spec.status as StatusGlyphId;
    const def = statusConfig?.effects[spec.status];
    const turns = spec.turns ?? def?.turns ?? 1;
    const baseMag = spec.magnitude ?? def?.magnitude ?? 0;
    const scales = isScalingSupport && spec.status !== 'spdUp';
    const bonus = scales && (spec.status === 'atkUp' || spec.status === 'defDown')
      ? (bonusMap[spec.status] ?? 0)
      : 0;
    const magnitude = baseMag * (scales ? potency : 1) + bonus;
    const pct = percent(magnitude);

    switch (spec.status) {
      case 'atkUp':
        chips.push({
          id,
          label: `ATK Up ${pct}`,
          summary: `+${pct} ATK · ${turns}t`,
          detail: `Raises the strongest ally's ATK by ${pct} for ${turnsText(turns)}. Scales with Skill Tomes and Evolution.`,
          tone: 'buff',
          magnitude,
          turns,
          scales: true,
        });
        break;
      case 'spdUp':
        chips.push({
          id,
          label: `SPD Up ${pct}`,
          summary: `+${pct} SPD · ${turns}t`,
          detail: `Raises the strongest ally's SPD by ${pct} for ${turnsText(turns)}. Fixed value (does not scale with Tomes or Evolution).`,
          tone: 'buff',
          magnitude,
          turns,
          scales: false,
        });
        break;
      case 'dmgReduction':
        chips.push({
          id,
          label: `Guard ${pct}`,
          summary: `-${pct} DMG taken · ${turns}t`,
          detail: `Reduces damage taken by ${pct} for ${turnsText(turns)} when healed. Fixed value (does not scale with Tomes or Evolution).`,
          tone: 'buff',
          magnitude,
          turns,
          scales: false,
        });
        break;
      case 'hot':
        chips.push({
          id,
          label: `Regen ${pct}`,
          summary: `${pct} max HP/t · ${turns}t`,
          detail: `Restores ${pct} max HP at turn start for ${turnsText(turns)} when healed. Fixed value (does not scale with Tomes or Evolution).`,
          tone: 'buff',
          magnitude,
          turns,
          scales: false,
        });
        break;
      case 'atkDown':
        chips.push({
          id,
          label: `ATK Down ${pct}`,
          summary: `-${pct} ATK · ${turns}t`,
          detail: `Reduces the target enemy's ATK by ${pct} for ${turnsText(turns)}. Scales with Skill Tomes and Evolution.`,
          tone: 'debuff',
          magnitude,
          turns,
          scales: true,
        });
        break;
      case 'defDown':
        chips.push({
          id,
          label: `DEF Down ${pct}`,
          summary: `-${pct} DEF · ${turns}t`,
          detail: `Reduces the target enemy's DEF by ${pct} for ${turnsText(turns)}. Scales with Skill Tomes and Evolution.`,
          tone: 'debuff',
          magnitude,
          turns,
          scales: true,
        });
        break;
      case 'spdDown':
        chips.push({
          id,
          label: `SPD Down ${pct}`,
          summary: `-${pct} SPD · ${turns}t`,
          detail: `Reduces the primary target's SPD by ${pct} for ${turnsText(turns)} on hit. Fixed value (does not scale with Tomes or Evolution).`,
          tone: 'debuff',
          magnitude,
          turns,
          scales: false,
        });
        break;
      case 'dot':
        chips.push({
          id,
          label: `Bleed ${pct}`,
          summary: `${pct} max HP/t · ${turns}t`,
          detail: `Deals ${pct} max HP per turn for ${turnsText(turns)} on primary hit (half on bosses, stacks up to ${def?.maxStacks ?? 3}). Fixed value (does not scale with Tomes or Evolution).`,
          tone: 'debuff',
          magnitude,
          turns,
          scales: false,
        });
        break;
      case 'stun':
        chips.push({
          id,
          label: `Stun ${turns}t`,
          summary: `Skips ${turnsText(turns)}`,
          detail: `Stuns the primary target for ${turnsText(turns)} on hit, skipping their action (blocked by Steadfast). Fixed duration.`,
          tone: 'control',
          turns,
          scales: false,
        });
        break;
      default:
        break;
    }
  }

  return chips;
}

function signatureDescription(heroId: string, rank: number, evolve: number): string {
  const definition = getPartyHeroDefinition(heroId);
  const ability = rankedActive(heroId, rank, evolve);
  const cd = `${ability.cooldownTurns}-turn cooldown`;
  switch (ability.kind) {
    case 'shield':
      return `Self-shield ${percent(ability.shieldFraction ?? 0)} max HP for ${turnsText(ability.durationTurns ?? 0)} when threatened or below ${percent(ability.hpThreshold ?? 0)} HP; ${cd}.`;
    case 'selfHeal':
      return `Heal ${percent(ability.healCoefficient ?? 0)} max HP below ${percent(ability.hpThreshold ?? 0)} HP; ${cd}.`;
    case 'cleave': {
      const secondaryTargets = ability.maxSecondaryTargets ?? 1;
      const nearby = secondaryTargets === 1 ? 'one nearby foe' : `${secondaryTargets} nearby foes`;
      return `${percent(ability.coefficient ?? 0)} damage in ${ability.radius ?? 0} range, plus ${percent(ability.secondaryCoefficient ?? 0)} to ${nearby}; ${cd}.`;
    }
    case 'projectile':
      return `${percent(ability.coefficient ?? 0)} ranged damage within ${definition.basic.range} range; ${cd}.`;
    case 'burstHeal':
      return `Heal ${percent(ability.healCoefficient ?? 0)} ATK to an ally below ${percent(ability.hpThreshold ?? 0)} HP; ${cd}.`;
    case 'weaken':
      return `Reduce enemy ATK ${percent(ability.atkReduction ?? 0)} and DEF ${percent(ability.defReduction ?? 0)} for ${turnsText(ability.durationTurns ?? 0)}; ${cd}.`;
    case 'buff':
      return `Give the strongest ally +${percent(ability.atkBonus ?? 0)} ATK and +${percent(CONFIG.statusEffects?.effects.spdUp?.magnitude ?? 0)} SPD for ${turnsText(ability.durationTurns ?? 0)}; ${cd}.`;
    case 'fireball':
      return `${percent(ability.coefficient ?? 0)} damage in ${ability.radius ?? 0} radius, ${percent(ability.secondaryCoefficient ?? 0)} to nearby foes; ${cd}.`;
    case 'singleBurst':
      return `${percent(ability.coefficient ?? 0)} damage to one foe within ${definition.basic.range} range; ${cd}.`;
    case 'selfSustain':
      return `${percent(ability.coefficient ?? 0)} melee damage and heal ${percent(ability.healCoefficient ?? 0)} max HP on a valid hit; ${cd}.`;
    case 'intercept':
      return `Intercept a committed hit within ${ability.range ?? 0} range.`;
  }
}

function basicSummary(heroId: string): string {
  const { basic } = getPartyHeroDefinition(heroId);
  if (basic.id === 'priest-heal-or-bolt') {
    return `Heals a wounded ally for ${percent(basic.coefficient)} ATK; bolts a foe for ${percent(basic.fallbackCoefficient ?? 0.7)} ATK when healthy.`;
  }
  const styleLabel = basic.style === 'melee' ? 'Melee strike' : basic.style === 'projectile' ? 'Ranged shot' : 'Magic bolt';
  return `${styleLabel} for ${percent(basic.coefficient)} ATK.`;
}

function passiveSummary(heroId: string): string {
  const definition = getPartyHeroDefinition(heroId);
  const { passive } = definition;
  switch (passive.kind) {
    case 'intercept':
      return 'Draws enemy attacks to the frontline while alive.';
    case 'healGuard':
      return `Heals grant ${percent(passive.coefficient ?? 0)} damage reduction for ${turnsText(passive.durationTurns ?? 1)}.`;
    case 'sameTargetRamp':
      return `Repeated hits on one target gain +${percent(passive.coefficient ?? 0)} damage, up to +${percent(passive.cap ?? 0)}.`;
    case 'fourthSelfHeal':
      return `Every 4th strike heals ${percent(passive.coefficient ?? 0)} of damage dealt.`;
    case 'fourthBonus':
      return `Every 4th shot deals +${percent(passive.coefficient ?? 0)} bonus damage.`;
    case 'firstWeakenShield':
      return `First weaken grants a ${percent(passive.shieldFraction ?? 0)} max HP shield for ${turnsText(passive.durationTurns ?? 2)}.`;
    case 'livingAura':
      return `Reduces enemy ATK by ${percent(passive.atkReduction ?? 0)} while alive.`;
    case 'thirdSplash':
      return `Every 3rd shot splashes ${percent(passive.coefficient ?? 0)} damage in ${passive.radius ?? 0} range.`;
    case 'fourthGuard':
      return 'Every 4th hit grants the party a defensive guard.';
  }
}

/** Complete, truthful kit summary for the Heroes → Skills screen. */
export function heroKitSummary(heroId: string, rank: number, evolve = 0): HeroKitSummary {
  const definition = getPartyHeroDefinition(heroId);
  const e2Pct = Math.round((CONFIG.heroProgression.e2Potency - 1) * 100);
  return {
    signature: {
      name: activeSkillName(heroId),
      description: signatureDescription(heroId, rank, evolve),
    },
    basic: {
      name: BASIC_NAMES[definition.basic.id] ?? 'Basic Attack',
      summary: basicSummary(heroId),
    },
    passive: {
      name: PASSIVE_NAMES[definition.passive.kind] ?? 'Passive',
      summary: passiveSummary(heroId),
    },
    milestones: [
      { rank: 2, label: 'E2', text: `+${e2Pct}% signature potency`, unlocked: evolve >= 2 },
      { rank: 4, label: 'E4', text: heroConfig(heroId).evolveE4.text, unlocked: evolve >= 4 },
    ],
    strength: definition.strength,
    weakness: definition.weakness,
  };
}
