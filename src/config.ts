import design from './design-config.json';
import uiTokens from './ui-tokens.json';
import { z } from 'zod';

export const roleSchema = z.enum(['tank', 'warrior', 'ranger', 'mage', 'support']);
export const raritySchema = z.enum(['common', 'rare', 'epic', 'legendary']);
export const enemyKindSchema = z.enum(['grunt', 'archer', 'brute', 'boss_ch1', 'boss_ch2']);
export const slotSchema = z.enum(['weapon', 'armor', 'charm']);
export const runeSetSchema = z.enum(['swift', 'might', 'ward', 'fury', 'vigor', 'focus', 'leech', 'bastion']);
export const runeStatSchema = z.enum(['atk', 'hp', 'def', 'spd', 'atkPct', 'hpPct', 'defPct', 'critChance', 'critDamage']);
export const runeSlotSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]);
export type RuneSet = z.infer<typeof runeSetSchema>;
export type RuneStat = z.infer<typeof runeStatSchema>;
export type RuneSlot = z.infer<typeof runeSlotSchema>;
export type Role = z.infer<typeof roleSchema>;
export type Rarity = z.infer<typeof raritySchema>;
export type EnemyKind = z.infer<typeof enemyKindSchema>;
export type GearSlot = z.infer<typeof slotSchema>;
const heroDefinition = z.object({
  id: z.string(), name: z.string(), role: roleSchema, rarity: raritySchema, starter: z.boolean(),
  evolveE4: z.object({ kind: z.enum(['shield','coefficient','healCoefficient','defReduction','atkBonus','secondaryCoefficient','maxSecondaryTargets','cooldownTurns']), value: z.number().finite(), text: z.string().min(1) }).strict(),
  mod: z.object({ hp: z.number().optional(), atk: z.number().optional(), def: z.number().optional(),
    attackIntervalTicks: z.number().optional(), splashRadiusPx: z.number().optional() }),
});
const mobEnemy = z.object({
  hp: z.number().positive(), atk: z.number().positive(), def: z.number().nonnegative(),
  attackIntervalTicks: z.number().int().positive(), rangePx: z.number().positive(),
  speedPxPerSec: z.number().positive(), gold: z.number().nonnegative(), xp: z.number().nonnegative(),
}).strict();
const bossCleaveSkill = z.object({
  id: z.string().min(1), everyNthAttack: z.number().int().positive(), coefficient: z.number().positive(),
  radius: z.number().positive(), telegraphTicks: z.number().int().positive(), telegraphLabel: z.string().min(1),
}).strict();
const bossEnrageSkill = z.object({
  id: z.string().min(1), hpPct: z.number().gt(0).lte(1), atkMult: z.number().positive(),
  telegraphTicks: z.number().int().positive(), telegraphLabel: z.string().min(1),
  burstCoefficient: z.number().positive(), burstGlobal: z.boolean(),
}).strict();
const bossEnemy = z.object({
  name: z.string().min(1), displayName: z.string().min(1), title: z.string().min(1),
  heroSprite: z.string().min(1), scale: z.number().int().min(1).max(4),
  tint: z.string().min(1), outline: z.string().min(1),
  hp: z.number().positive(), atk: z.number().positive(), def: z.number().nonnegative(),
  attackIntervalTicks: z.number().int().positive(), rangePx: z.number().positive(),
  speedPxPerSec: z.number().positive(),
  skills: z.object({ cleave: bossCleaveSkill, enrage: bossEnrageSkill }).strict(),
  gold: z.number().nonnegative(), xp: z.number().nonnegative(),
}).strict();
export type BossEnemyConfig = z.infer<typeof bossEnemy>;
const enemiesConfig = z.object({
  scalingPerStage: z.number().positive(), scalingFormula: z.string(),
  grunt: mobEnemy, archer: mobEnemy, brute: mobEnemy,
  boss_ch1: bossEnemy, boss_ch2: bossEnemy,
}).strict();
const wave = z.union([
  z.object({ enemies: z.array(enemyKindSchema).nonempty() }),
  z.object({ boss: enemyKindSchema, adds: z.array(enemyKindSchema).max(2) }),
]);
const stageCommon = { id: z.string(), index: z.number().int().positive(), chapter: z.number().int().positive(),
  firstClearTickets: z.number().int().nonnegative(), waves: z.array(wave).nonempty() };
// Normal stages omit timeoutSec and end only on a wipe or a clear. Bosses require a positive timeoutSec.
const stageDefinition = z.discriminatedUnion('isBoss', [
  z.strictObject({ ...stageCommon, isBoss: z.literal(false) }),
  z.strictObject({ ...stageCommon, isBoss: z.literal(true), timeoutSec: z.number().positive() }),
]);
// Replace design-config.json with the designer's next delivery; config.json wins over prose.
// Only underspecified implementation/presentation constants are added here.
export const farmTempoSchema = z.object({ nonBossFarmTimeScale: z.number().int().min(1).max(4).default(1), nonBossFarmMinCycleSec: z.number().finite().nonnegative().default(0),
  // design.md §20: pad COMPLETE boss repeats to the farm floor at native speed. Absent = no pad (the 1.4.3 behaviour).
  bossRepeatMinCycle: z.boolean().optional() });
const critPopupSchema = z.object({
  color: z.string().min(1),
  enemyColor: z.string().min(1),
  fontPx: z.number().int().positive(),
  bold: z.boolean(),
  suffix: z.string(),
  holdMultiplier: z.number().positive(),
  riseMultiplier: z.number().positive(),
  scalePunchStart: z.number().positive(),
  scalePunchMs: z.number().nonnegative(),
  shakePx: z.number().nonnegative(),
  shakeMs: z.number().nonnegative(),
}).strict();
export const critConfigSchema = z.object({
  baseChance: z.number().min(0).max(1),
  baseDamage: z.number().min(1),
  chanceCap: z.number().min(0).max(1),
  damageCap: z.number().min(1),
  roleChance: z.record(roleSchema, z.number().min(0).max(1)),
  enemyBaseChance: z.number().min(0).max(1),
  enemyBaseDamage: z.number().min(1),
  bossChance: z.number().min(0).max(1),
  bossDamage: z.number().min(1),
  popup: critPopupSchema,
}).strict();
/**
 * v1.4 code requests (design.md §18). config.json → `v14` carries the designer's *target* values; the game reads them only
 * for rules switched on with setV14Rules(). With no rules on, every rule takes its §18 default.
 * Under 1.4.2 the first-clear ticket table and farmTicketChance are live at top level, so a rules-off replay is not 1.3.0-identical.
 * Implemented here: CR-14-08 chestChoice, CR-14-09 farmChest, CR-14-01/02 recruitPity, CR-14-03 gearFortune,
 * CR-14-04 expeditionChests, CR-14-05 offlineTickets.
 * Other v14 keys are parsed loosely and stay inert.
 */
const v14Schema = z.looseObject({
  chestChoice: z.looseObject({ options: z.number().int().min(1).max(2), fromStage: z.number().int().positive() }),
  farmChest: z.looseObject({ baseChance: z.number().min(0).max(1), guaranteeEvery: z.number().int().positive(), fromStage: z.number().int().positive() }),
  gacha: z.looseObject({ legendaryPityEvery: z.number().int().min(2), legendaryPityPrefersUnowned: z.boolean(), newHeroGuaranteeEvery: z.number().int().min(2) }),
  gearPity: z.looseObject({ legendaryEvery: z.number().int().min(2), firstLegendaryBy: z.number().int().min(2), rollUnits: z.looseObject({ chest: z.number().int().positive(), expeditionChest: z.number().int().positive() }) }),
  offline: z.looseObject({ expeditionChestsPerHour: z.number().positive(), expeditionBestOf: z.number().int().positive(), expeditionChestMax: z.number().int().positive(), ticketRateVsOnline: z.number().min(0).max(1) }),
});
export const V14_DESIGN = v14Schema.parse(design.v14);
export const v14RuleSchema = z.enum(['chestChoice', 'farmChest', 'recruitPity', 'gearFortune', 'expeditionChests', 'offlineTickets']);
export type V14Rule = z.infer<typeof v14RuleSchema>;
export interface V14Live {
  chestChoice: { options: number; fromStage: number };
  farmChest: { baseChance: number; guaranteeEvery: number; fromStage: number } | null;
  /** CR-14-01 legendaryPityEvery / CR-14-02 newHeroGuaranteeEvery; 0 = off. */
  recruit: { legendaryPityEvery: number; legendaryPityPrefersUnowned: boolean; newHeroGuaranteeEvery: number };
  /** CR-14-03; 0 = off. chestUnits = Fortune roll units per normal chest. */
  fortune: { legendaryEvery: number; firstLegendaryBy: number; chestUnits: number; expeditionUnits: number };
  /** CR-14-04 (expeditionChestsPerHour 0 = the 1.3.0 1 per offlineChestEveryHours, max offlineChestMax) and CR-14-05 (ticketRateVsOnline 0 = no offline tickets). */
  offline: { expeditionChestsPerHour: number; expeditionBestOf: number; expeditionChestMax: number; ticketRateVsOnline: number };
}
// §18 defaults: options 1 (off), farmChest null (→ rewards.farmChestChance everywhere), pity and Fortune 0 (off).
const v14Defaults = (): V14Live => ({ chestChoice: { options: 1, fromStage: 1 }, farmChest: null,
  recruit: { legendaryPityEvery: 0, legendaryPityPrefersUnowned: true, newHeroGuaranteeEvery: 0 },
  fortune: { legendaryEvery: 0, firstLegendaryBy: 0, chestUnits: 1, expeditionUnits: 1 },
  offline: { expeditionChestsPerHour: 0, expeditionBestOf: 1, expeditionChestMax: 0, ticketRateVsOnline: 0 } });
export const salvageSchema = z.object({ protectEquipped: z.boolean(), protectLocked: z.boolean(), lockMax: z.number().int().nonnegative() }).strict();
export type SalvageRules = z.infer<typeof salvageSchema>;
/** Code defaults when `gear.salvage` is absent: 1.4.2 behaviour (overflow may salvage equipped items; locking disabled). */
export const SALVAGE_DEFAULTS: SalvageRules = { protectEquipped: false, protectLocked: false, lockMax: 0 };
export const SALVAGE_DESIGN: SalvageRules | null = salvageSchema.optional().parse((design.gear as { salvage?: unknown }).salvage) ?? null;
export function setSalvageRules(rules: SalvageRules | 'design' | 'default'): SalvageRules {
  const next = rules === 'design' ? { ...(SALVAGE_DESIGN ?? SALVAGE_DEFAULTS) } : rules === 'default' ? { ...SALVAGE_DEFAULTS } : salvageSchema.parse(rules);
  CONFIG.gear.salvage = next;
  return { ...CONFIG.gear.salvage };
}
export function activeSalvageRules(): SalvageRules { return { ...CONFIG.gear.salvage }; }

const statusPolarity = z.enum(['buff', 'debuff']);
const statusStack = z.enum(['refresh', 'strongest', 'add']);
const statusEffectEntry = z.object({
  polarity: statusPolarity, stack: statusStack, maxStacks: z.number().int().positive(),
  turns: z.number().int().positive(), magnitude: z.number().nonnegative().optional(),
  bossScale: z.number().positive().optional(), control: z.boolean().optional(),
  bossTurns: z.number().int().positive().optional(), grantedOnStunEnd: z.boolean().optional(),
  cleansable: z.boolean().optional(),
}).strict();
const statusApplyRule = z.object({
  status: z.string().min(1), target: z.enum(['abilityTarget', 'self', 'primaryHit', 'everyHit']),
  when: z.enum(['healed']).optional(), turns: z.number().int().positive().optional(),
  magnitude: z.number().nonnegative().optional(), display: z.string().min(1).optional(),
  on: z.string().min(1).optional(),
}).strict();
export const statusEffectsSchema = z.object({
  durationUnit: z.literal('ownTurns'),
  caps: z.object({
    atkUp: z.number().nonnegative(), atkDown: z.number().nonnegative(), defDown: z.number().nonnegative(),
    dmgReduction: z.number().nonnegative(), spdUp: z.number().nonnegative(), spdDown: z.number().nonnegative(),
  }).strict(),
  display: z.object({
    iconPx: z.number().int().positive(), gapPx: z.number().int().nonnegative(),
    maxVisible: z.number().int().positive(), maxVisibleBoss: z.number().int().positive(),
    rowOffsetAboveHpPx: z.number().int().positive(),
    frame: z.object({
      buff: z.string().min(1), debuff: z.string().min(1), control: z.string().min(1),
      bossDebuff: z.string().min(1), overflow: z.string().min(1),
    }).strict(),
    dotNumber: z.string().min(1), hotNumber: z.string().min(1), lastTurnDigit: z.string().min(1),
  }).strict(),
  effects: z.record(z.string(), statusEffectEntry),
  cleanse: z.record(z.string(), z.object({ count: z.number().int().positive(), order: z.array(z.string().min(1)).nonempty() }).strict()),
  apply: z.object({
    heroes: z.record(z.string(), z.array(statusApplyRule)),
    enemies: z.record(z.string(), z.array(statusApplyRule)),
  }).strict(),
}).strict();
export type StatusEffectsConfig = z.infer<typeof statusEffectsSchema>;
const parsedStatusEffects = statusEffectsSchema.optional().parse(
  (design as { statusEffects?: unknown }).statusEffects,
) ?? null;

const vfxAnchorSchema = z.enum(['target', 'caster', 'head']);
const vfxSlotSchema = z.enum(['chest', 'head', 'feet']);
const vfxBlendSchema = z.enum(['lighter', 'source-over']);
const vfxSheetBinding = z.object({
  sheet: z.string().min(1),
  impactFrame: z.number().int().nonnegative().optional(),
  anchor: vfxAnchorSchema.optional(),
  slot: vfxSlotSchema.optional(),
  offsetX: z.number().optional(),
  offsetY: z.number().optional(),
  scale: z.number().positive().optional(),
  blend: vfxBlendSchema.optional(),
  loop: z.boolean().optional(),
  castTimeTicks: z.number().int().nonnegative().optional(),
}).strict();
const vfxSkillBinding = vfxSheetBinding.extend({
  heal: vfxSheetBinding.optional(),
}).strict();
export const vfxSchema = z.object({
  enabled: z.boolean().default(true),
  cap: z.number().int().positive().default(16),
  skills: z.record(z.string(), vfxSkillBinding),
  statuses: z.record(z.string(), vfxSheetBinding),
}).strict();
export type VfxAnchor = z.infer<typeof vfxAnchorSchema>;
export type VfxSlot = z.infer<typeof vfxSlotSchema>;
export type VfxStatusBinding = z.infer<typeof vfxSheetBinding>;
export type VfxSkillBinding = z.infer<typeof vfxSkillBinding>;
export type VfxConfig = z.infer<typeof vfxSchema>;
const parsedVfx = vfxSchema.parse((design as { vfx?: unknown }).vfx);


const hallDefinition = z.object({
  name: z.string(), echo: z.string(), tint: z.string(), unlockStage: z.number().int().positive(),
  stageOffset: z.number().int().nonnegative(), adds: z.array(enemyKindSchema).max(2),
  cleaveEvery: z.number().int().positive(), enrageHpPct: z.number().gt(0).lte(1),
}).strict();
const chance = z.number().min(0).max(1);
const hallConfig = z.object({
  timeoutSec: z.number().positive(), gold: z.array(z.number().int().positive()).length(10),
  embers: hallDefinition, hexes: hallDefinition,
  rationChances: z.array(z.array(chance).length(3).refine(row => row.reduce((sum, x) => sum + x, 0) <= 1)).length(10),
  tomeChances: z.array(chance).length(10),
}).strict();

/** Next-goal banner sources, in the order `goals.priority` lists them. */
export const goalKindSchema = z.enum(['guide', 'claim', 'evolve', 'levelUp', 'stage', 'daily', 'milestone']);
export type GoalKind = z.infer<typeof goalKindSchema>;
export const altarOfferSchema = z.enum(['rationBasic', 'rationFine', 'tome', 'ticket']);
export type AltarOffer = z.infer<typeof altarOfferSchema>;
const altarAmount = z.number().int().positive();
const parsedEnemies = enemiesConfig.parse(design.enemies);
const runeRange = z.tuple([z.number().nonnegative(), z.number().nonnegative()]).refine(([lo, hi]) => hi >= lo);
const runeBonus = z.object({ atkPct: z.number().nonnegative().optional(), hpPct: z.number().nonnegative().optional(), defPct: z.number().nonnegative().optional(), spdPct: z.number().nonnegative().optional(), critChance: z.number().nonnegative().optional(), critDamage: z.number().nonnegative().optional(), startShield: z.number().nonnegative().optional(), healingReceived: z.number().nonnegative().optional(), turnHeal: z.number().nonnegative().optional(), skillPotency: z.number().nonnegative().optional(), lifesteal: z.number().nonnegative().optional(), damageReduction: z.number().nonnegative().optional() }).strict();
const runeConfig = z.object({ unlockStage: z.number().int().positive(), inventoryCap: z.number().int().positive(), lockMax: z.number().int().nonnegative(), firstClearCount: z.number().int().positive(), farmDropChance: z.number().min(0).max(1), offlineDropChance: z.number().min(0).max(1), salvageBaseGold: z.number().int().nonnegative(), salvageSpentFraction: z.number().min(0).max(1), rarityOdds: z.record(raritySchema, z.number().min(0).max(1)), rarityMult: z.record(raritySchema, z.number().positive()), flatStageGrowth: z.number().nonnegative(), mainPerLevel: z.number().positive(), mainBySlot: z.record(z.string(), z.partialRecord(runeStatSchema, runeRange)), startingSubs: z.record(raritySchema, z.number().int().min(0).max(4)), subRoll: z.partialRecord(runeStatSchema, runeRange), milestones: z.array(z.number().int().positive()).length(4), upgrade: z.object({ maxLevel: z.literal(15), costBase: z.number().positive(), costExp: z.number().positive(), successRate: z.array(z.number().min(0).max(1)).length(16) }).strict(), sets: z.record(runeSetSchema, z.object({ two: runeBonus, four: runeBonus }).strict()), powerEstimate: z.object({ startShield: z.number().nonnegative(), turnHeal: z.number().nonnegative(), healingReceived: z.number().nonnegative(), lifesteal: z.number().nonnegative(), damageReduction: z.number().nonnegative(), skillPotency: z.number().nonnegative() }).strict() }).strict().refine(value => Object.keys(value.mainBySlot).join() === '1,2,3,4,5,6').refine(value => Math.abs(Object.values(value.rarityOdds).reduce((sum, odds) => sum + odds, 0) - 1) < 1e-9);
export const CONFIG = {
  ...design,
  enemies: parsedEnemies,
  shardAltar: z.object({
    releaseShards: z.record(raritySchema, altarAmount), refreshGold: altarAmount, stock: altarAmount,
    offerCount: altarAmount.max(altarOfferSchema.options.length - 1),
    prices: z.record(altarOfferSchema, z.object({ shards: altarAmount, gold: altarAmount })),
  }).parse(design.shardAltar),
  skillTomes: z.object({
    ranks: z.array(z.object({ gold: z.number().int().positive(), potency: z.number().gt(1) })).length(4),
    tomesPerRank: z.number().int().positive(), overflowTomes: z.number().int().positive(),
    releaseTomes: z.record(raritySchema, z.number().int().nonnegative()),
  }).parse(design.skillTomes),
  heroProgression: z.object({
    evolveGold: z.array(z.number().int().positive()).length(6),
    evolveMult: z.array(z.number().positive()).length(7),
    e2Potency: z.number().gt(1),
    rations: z.object({ basic: z.number().int().positive(), fine: z.number().int().positive(), rich: z.number().int().positive() }).strict(),
    stageBasicChance: chance, chestBasic: z.number().int().nonnegative(),
  }).strict().parse(design.heroProgression),
  goals: z.object({ priority: z.array(goalKindSchema).nonempty().refine(list => new Set(list).size === list.length, 'Goal kinds must be unique') }).strict().parse(design.goals),
  halls: hallConfig.parse(design.halls),
  statusEffects: parsedStatusEffects,
  vfx: parsedVfx,
  gear: { ...design.gear, salvage: { ...SALVAGE_DEFAULTS } },
  runes: runeConfig.parse(design.runes),
  v14: v14Defaults(),
  combat: { ...design.combat, ...farmTempoSchema.parse(design.combat), crit: critConfigSchema.parse(design.combat.crit) },
  progression: { ...design.progression, ...z.object({ powerGainRetryMinSec: z.number().finite().nonnegative().default(0) }).parse(design.progression) },
  ui: uiTokens,
  heroes: z.array(heroDefinition).parse(design.heroes),
  stages: z.array(stageDefinition).parse(design.stages),
  runtime: {
    eventLogLimit: 600, saveKey: 'taskbar-legends:v1', autosaveSeconds: 5, maxFrameDeltaSeconds: 0.25,
    maxStepTicks: 20_000_000, damageFloatSeconds: 0.8, minAttackIntervalTicks: 8,
    hpPower: 0.2, atkPower: 4, defPower: 2, salvageSpentPct: 0.1, salvageBase: 5, chestChoiceQueueMax: 3,
    duplicateGold: 100, pityEpicChance: 0.765, pityLegendaryChance: 0.235,
    percentPrecision: 1000, rewardRounding: 'nearest',
    gearSecondaryPower: 100, maxCampaignWaves: Math.max(...design.stages.map(stage => stage.waves.length)),
    maxEnemiesPerWave: 10,
    textCacheLimit: 512, damageLabelMaxPerTarget: 3, damageCoalesceSeconds: 0.25, damageLabelSeconds: 0.65, damageRisePx: 32,
  },
  desktop: { closedLogicalHeight: uiTokens.closed.height, expandedLogicalHeight: uiTokens.expanded.height, cursorPollMs: 16, monitorPollMs: 500, errorLimit: 30 },
  view: {
    canvasHeight: uiTokens.closed.height, stripHeight: uiTokens.closed.coreHeight, defaultWidth: 1280, minWidth: 320, maxDpr: 2,
    baselineY: uiTokens.closed.baselineY, bossCountdownWarnSec: 5, hitFlashMs: 90, hitFlashColor: '#ffffff', hurtFallbackMs: 200, attackFallbackMs: 500, heroWidth: 18, heroHeight: 23, enemyWidth: 18, enemyHeight: 21,
    bossWidth: 27, bossHeight: 31, hpWidth: 26, hpHeight: 3,
    // Core-loop feedback (renderer-only; ages derive from event ticks so pause/step can land on any frame).
    upgradePopupSeconds: 1.2, stageCueSeconds: 2,
    background: '#101c27', floor: '#253b43', line: '#355253', text: '#e8eee5', muted: '#8babb0', gold: '#f0cf7f',
    heroAssets: { mw2: 'medieval-warrior-pack-2', hu1: 'huntress', wiz: 'wizard-pack', mw1: 'medieval-warrior-pack', mw3: 'medieval-warrior-pack-3', mh1: 'martial-hero', hk1: 'hero-knight', mh2: 'martial-hero-2', hu2: 'huntress-2', ew1: 'evil-wizard', priest: 'priest', hk2: 'hero-knight-2', mk1: 'medieval-king-pack', fw: 'fantasy-warrior', ew2: 'evil-wizard-2', mk2: 'medieval-king-pack-2', mh3: 'martial-hero-3', ew3: 'evil-wizard-3' } satisfies Record<string, string>,
    enemyAssets: {
      grunt: 'goblin', archer: 'skeleton', brute: 'mushroom',
      boss_ch1: parsedEnemies.boss_ch1.heroSprite, boss_ch2: parsedEnemies.boss_ch2.heroSprite,
    },
    roleColors: { tank: '#74baf4', warrior: '#e9b678', ranger: '#9cdea5', mage: '#c3a0f0', support: '#83dccc' },
    enemyColors: { grunt: '#e39a79', archer: '#e6b76e', brute: '#c97a91', boss_ch1: parsedEnemies.boss_ch1.tint, boss_ch2: parsedEnemies.boss_ch2.tint },
  },
};
export function bossConfig(kind: 'boss_ch1' | 'boss_ch2'): BossEnemyConfig {
  return CONFIG.enemies[kind];
}
export function isBossEnemyId(id: string): id is 'boss_ch1' | 'boss_ch2' {
  return id === 'boss_ch1' || id === 'boss_ch2';
}
/** UI tokens (M3 adds rarity, badges, gacha, offlineRewards); typed from the JSON, no UI consumes the M3 blocks yet. */
export type UiTokens = typeof uiTokens;
export type RarityTokens = UiTokens['rarity'];
export type BadgeTokens = UiTokens['badges'];
export type GachaTokens = UiTokens['gacha'];
export type OfflineRewardsTokens = UiTokens['offlineRewards'];
export type CoreLoopFeedbackTokens = UiTokens['coreLoopFeedback'];
export type RarityDropTokens = UiTokens['rarityDrop'];
export type FontTokens = UiTokens['font'];
/** Switches v1.4 rules on (designer values) or back to their §18 defaults (off). Rules are not saved. From 1.4.2 the game and sim default to all six on; pass none to opt out. */
export function setV14Rules(rules: readonly V14Rule[]): void {
  const on = new Set(rules.map(rule => v14RuleSchema.parse(rule)));
  CONFIG.v14.chestChoice = on.has('chestChoice') ? { options: V14_DESIGN.chestChoice.options, fromStage: V14_DESIGN.chestChoice.fromStage } : v14Defaults().chestChoice;
  CONFIG.v14.farmChest = on.has('farmChest') ? { baseChance: V14_DESIGN.farmChest.baseChance, guaranteeEvery: V14_DESIGN.farmChest.guaranteeEvery, fromStage: V14_DESIGN.farmChest.fromStage } : null;
  const gacha = V14_DESIGN.gacha, gear = V14_DESIGN.gearPity;
  CONFIG.v14.recruit = on.has('recruitPity') ? { legendaryPityEvery: gacha.legendaryPityEvery, legendaryPityPrefersUnowned: gacha.legendaryPityPrefersUnowned, newHeroGuaranteeEvery: gacha.newHeroGuaranteeEvery } : v14Defaults().recruit;
  // Expedition Chests count rollUnits.expeditionChest (4) toward Fortune; with expeditionChests off, offline chests are normal chests (1).
  CONFIG.v14.fortune = on.has('gearFortune') ? { legendaryEvery: gear.legendaryEvery, firstLegendaryBy: gear.firstLegendaryBy, chestUnits: gear.rollUnits.chest,
    expeditionUnits: on.has('expeditionChests') ? gear.rollUnits.expeditionChest : gear.rollUnits.chest } : v14Defaults().fortune;
  const away = V14_DESIGN.offline, legacy = v14Defaults().offline;
  CONFIG.v14.offline = { ...(on.has('expeditionChests') ? { expeditionChestsPerHour: away.expeditionChestsPerHour, expeditionBestOf: away.expeditionBestOf, expeditionChestMax: away.expeditionChestMax } : legacy),
    ticketRateVsOnline: on.has('offlineTickets') ? away.ticketRateVsOnline : 0 };
}
export function activeV14Rules(): V14Rule[] {
  const on: Record<V14Rule, boolean> = { chestChoice: CONFIG.v14.chestChoice.options > 1, farmChest: CONFIG.v14.farmChest !== null,
    recruitPity: CONFIG.v14.recruit.legendaryPityEvery > 0 || CONFIG.v14.recruit.newHeroGuaranteeEvery > 0, gearFortune: CONFIG.v14.fortune.legendaryEvery > 0,
    expeditionChests: CONFIG.v14.offline.expeditionChestsPerHour > 0, offlineTickets: CONFIG.v14.offline.ticketRateVsOnline > 0 };
  return v14RuleSchema.options.filter(rule => on[rule]);
}
/** Parse `?v14=` / `--v14`. 1.4.2 default is all six rules; `none` opts out. Unknown comma-list names are ignored. */
export function parseV14Flag(value: string | null | undefined): V14Rule[] {
  if (value === 'none') return [];
  if (value === 'all' || value === null || value === undefined) return [...v14RuleSchema.options];
  return value.split(',').filter(rule => v14RuleSchema.safeParse(rule).success).map(rule => v14RuleSchema.parse(rule));
}
export const TICK_MS = 1000 / CONFIG.sim.ticksPerSecond;
export const ticksForSeconds = (seconds: number): number => Math.round(seconds * CONFIG.sim.ticksPerSecond);
export function stageConfig(stage: number) {
  const value = CONFIG.stages[stage - 1];
  if (!value) throw new Error(`Unknown stage: ${stage}`);
  return value;
}
/** Boss countdown length. Normal stages have no timer. */
export function stageTimeoutSec(stage: number): number | null {
  const value = stageConfig(stage);
  return value.isBoss ? value.timeoutSec : null;
}
export function heroConfig(id: string) {
  const value = CONFIG.heroes.find(hero => hero.id === id);
  if (!value) throw new Error(`Unknown hero: ${id}`);
  return value;
}
export function vfxConfig(): VfxConfig { return CONFIG.vfx; }
export function statusEffectsEnabled(): boolean {
  return CONFIG.statusEffects !== null;
}
export function statusEffectsConfig(): StatusEffectsConfig | null {
  return CONFIG.statusEffects;
}
