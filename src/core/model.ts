import { heroStats } from './economy';
import { questGroupSchema, questStateSchema } from './quests';
import { z } from 'zod';
export const gameSpeedSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type GameSpeed = z.infer<typeof gameSpeedSchema>;
import { CONFIG, V14_DESIGN, altarOfferSchema, heroConfig, raritySchema, runeSetSchema, runeSlotSchema, runeStatSchema, slotSchema, stageConfig } from '../config';
import { getPartyEnemyDefinition, isPartyEnemyId } from './party-enemies';

const natural = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positive = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const stageNumber = positive.max(CONFIG.stages.length);
const finite = z.number().finite();
const skillRank = natural.max(CONFIG.skillTomes.ranks.length).optional(); // Absent in older saves and on untrained heroes.
const farmHeroStatsSchema = z.object({ id: z.string().min(1), skillRank, maxHp: positive, atk: positive, def: natural, spd: positive.optional(), attackTicks: positive.optional(),
  critChance: finite.nonnegative().max(1).optional(), critDamage: finite.nonnegative().optional() }).strict()
  .refine(hero => hero.spd !== undefined || hero.attackTicks !== undefined, 'Missing farm speed stat');
const farmHeroesSchema = z.array(farmHeroStatsSchema).length(CONFIG.sim.partySize).superRefine((heroes, context) => {
  if (new Set(heroes.map(hero => hero.id)).size !== heroes.length || heroes.some(hero => !CONFIG.heroes.some(definition => definition.id === hero.id)))
    context.addIssue({ code: 'custom', message: 'Farm formation hero ids must be known and distinct' });
});
const farmRulesSignatureSchema = z.string().min(1).max(128);
export const hallIdSchema = z.enum(['embers', 'hexes']);
export type HallId = z.infer<typeof hallIdSchema>;
const floorNumber = positive.max(CONFIG.halls.gold.length);
export const emptyRations = () => ({ basic: 0, fine: 0, rich: 0 });
export const emptyMaterials = () => ({ rations: emptyRations(), tomes: 0 });
const fraction = finite.nonnegative().lt(1);
const rationCounts = (value: typeof natural | typeof fraction) => z.object({ basic: value, fine: value, rich: value }).strict();
const materialsSchema = z.object({ rations: rationCounts(natural), tomes: natural }).strict();
const hallRecords = z.array(finite.positive()).max(CONFIG.halls.gold.length);
const hallsSchema = z.object({
  best: z.object({ embers: hallRecords, hexes: hallRecords }).strict(),
  rng: natural.max(0xffffffff).optional(),
  fractions: z.object({ rations: rationCounts(fraction), tomes: fraction }).strict().optional(),
}).strict();
const encounterFarmContextSchema = z.object({ encounter: positive, stage: stageNumber, hall: hallIdSchema.optional(), startedTick: natural,
  rulesSignature: farmRulesSignatureSchema, heroes: farmHeroesSchema }).strict();
const farmProofSchema = z.object({ stage: stageNumber, hall: hallIdSchema.optional(), rulesSignature: farmRulesSignatureSchema, heroes: farmHeroesSchema,
  nativeSeconds: z.array(finite.positive()).min(1).max(CONFIG.idle.avgFarmClearSecWindow),
  wallSeconds: z.array(finite.positive()).min(1).max(CONFIG.idle.avgFarmClearSecWindow) }).strict()
  .refine(proof => proof.nativeSeconds.length === proof.wallSeconds.length, 'Farm proof duration windows must match');
const statsSchema = z.object({ hp: natural, atk: natural, def: natural, atkPct: finite.nonnegative(), hpPct: finite.nonnegative(), speedPct: finite.nonnegative(),
  critChance: finite.nonnegative().optional(), critDamage: finite.nonnegative().optional() }).strict();
/** Stable item id: itm_<seed namespace>_<serial>, both 8 hex digits, so ids sort in acquisition order. */
export const itemIdSchema = z.string().regex(/^itm_[0-9a-f]{8}_[0-9a-f]{8}$/).brand<'ItemId'>();
export type ItemId = z.infer<typeof itemIdSchema>;
export const itemSourceSchema = z.enum(['drop', 'gacha', 'starter', 'migration']);
const equipmentSchema = z.object({ weapon: itemIdSchema.nullable(), armor: itemIdSchema.nullable(), charm: itemIdSchema.nullable() }).strict();
export const emptyRunes = (): [null, null, null, null, null, null] => [null, null, null, null, null, null];
export const runeIdSchema = z.string().regex(/^run_[0-9a-f]{8}_[0-9a-f]{8}$/).brand<'RuneId'>();
export type RuneId = z.infer<typeof runeIdSchema>;
const runeSlotsSchema = z.tuple([runeIdSchema.nullable(), runeIdSchema.nullable(), runeIdSchema.nullable(), runeIdSchema.nullable(), runeIdSchema.nullable(), runeIdSchema.nullable()]);
export const runeSchema = z.object({ id: runeIdSchema, set: runeSetSchema, slot: runeSlotSchema, rarity: raritySchema, level: natural.max(15), main: z.object({ stat: runeStatSchema, value: finite.nonnegative() }).strict(), subs: z.array(z.object({ stat: runeStatSchema, value: finite.nonnegative(), rolls: positive.max(5) }).strict()).max(4), locked: z.boolean(), dropStage: stageNumber, spent: natural }).strict().superRefine((rune, context) => {
  if (!CONFIG.runes.mainBySlot[String(rune.slot)]?.[rune.main.stat]) context.addIssue({ code:'custom',message:'Invalid rune main stat for slot' });
  const stats = rune.subs.map(sub => sub.stat);
  if (stats.includes(rune.main.stat) || new Set(stats).size !== stats.length || stats.some(stat => !CONFIG.runes.subRoll[stat])) context.addIssue({ code:'custom',message:'Duplicate or invalid rune substat' });
});
export type Rune = z.infer<typeof runeSchema>;
export const ownedHeroSchema = z.object({ id: z.string(), level: positive.max(CONFIG.growth.levelCap), xp: natural, evolve: natural.max(6), stones: natural, equipment: equipmentSchema,
  runes: runeSlotsSchema.optional(), skillRank, partyLocked: z.boolean().optional() }).strict();
export type OwnedHero = z.infer<typeof ownedHeroSchema>;
const gearFields = { slot: slotSchema, rarity: raritySchema, dropStage: stageNumber,
  level: natural.max(CONFIG.gear.upgrade.maxLevel), spent: natural, stats: statsSchema };
export const gearSchema = z.object({ id: itemIdSchema, templateId: z.string().min(1), tradeable: z.boolean(),
  acquiredAt: z.object({ tick: natural, source: itemSourceSchema }).strict(), ...gearFields,
  // §19: optional; absent means unlocked. Only `true` is stored, so older saves without the field load unchanged.
  locked: z.literal(true).optional() }).strict();
/** Save v1 gear: a per-save numeric id and no provenance. Only used to migrate old saves. */
export const gearV1Schema = z.object({ id: positive, ...gearFields }).strict();
export type Gear = z.infer<typeof gearSchema>;
const unitSchema = z.object({
  id: z.string(), sourceId: z.string(), side: z.enum(['hero', 'enemy']),
  hp: natural, maxHp: positive, atk: positive, def: natural, cooldown: natural, spd: positive.optional(), attackTicks: positive.optional(),
  range: finite.nonnegative(), x: finite, slot: natural, boss: z.boolean(), attacks: natural,
  critChance: finite.nonnegative().max(1).optional(), critDamage: finite.nonnegative().optional(),
  shield: natural, shieldUntilTick: natural, shieldProviderId: z.string().optional(), bornTick: natural, nativeBornTick: natural.optional(),
  radius: finite.nonnegative().optional(), speed: finite.nonnegative().optional(), facing: z.union([z.literal(-1), z.literal(1)]).optional(),
  targetId: z.string().nullable().optional(), moving: z.boolean().optional(),
  skillRank, evolve: natural.max(6).optional(), gauge: natural.optional(),
  openTurn: z.literal(true).optional(), shieldTurns: natural.optional(), shieldAppliedAtTick: natural.optional(),
  cooldowns: z.record(z.string(), natural).optional(),
  mana: natural.max(100).optional(),
  statuses: z.array(z.object({
    id: z.string().min(1), sourceId: z.string().min(1), targetId: z.string().min(1),
    stacks: positive, magnitude: finite, turnsLeft: natural,
    selfApplied: z.boolean().optional(), display: z.string().min(1).optional(), appliedAtTick: natural.optional(),
  }).strict()).optional(),
  partyCooldowns: z.record(z.string(), natural).optional(), procCounters: z.record(z.string(), finite.nonnegative()).optional(),
  guardReadyTick: natural.optional(), lastBasicTargetId: z.string().nullable().optional(), lastBasicRamp: finite.nonnegative().optional(),
  specialAction: z.discriminatedUnion('state', [
    z.object({ state: z.literal('assassinMark'), targetId: z.string(), startTick: natural, impactTick: natural }).strict(),
    z.object({ state: z.literal('assassinDash'), targetId: z.string(), targetX: finite, startX: finite, startTick: natural, impactTick: natural }).strict(),
    z.object({ state: z.literal('areaMark'), targetId: z.string(), centerX: finite, radius: finite.nonnegative(), startTick: natural, impactTick: natural, abilityId: z.string(), global: z.boolean().optional() }).strict(),
    z.object({ state: z.literal('areaImpact'), targetId: z.string(), centerX: finite, radius: finite.nonnegative(), startTick: natural, impactTick: natural, abilityId: z.string(), global: z.boolean().optional() }).strict(),
  ]).optional(),
  action: z.discriminatedUnion('state', [
    z.object({ state: z.literal('idle') }).strict(),
    z.object({ state: z.literal('windup'), kind: z.enum(['attack', 'heal']), targetId: z.string(), targetSide: z.enum(['hero', 'enemy']).optional(), targetSlot: natural.optional(), targetCount: natural.optional(), startTick: natural, impactTick: natural, contactTick: natural.optional(), attackEndTick: natural.optional(), returnEndTick: natural.optional(), readyTick: natural.optional(), abilityId: z.string().optional(), centerX: finite.optional(), radius: finite.nonnegative().optional(), interceptable: z.boolean().optional(), delivery: z.enum(['leap', 'cast']).optional() }).strict(),
    z.object({ state: z.literal('recovery'), kind: z.enum(['attack', 'heal']), targetId: z.string(), targetSide: z.enum(['hero', 'enemy']).optional(), targetSlot: natural.optional(), targetCount: natural.optional(), startTick: natural, impactTick: natural, contactTick: natural.optional(), attackEndTick: natural.optional(), returnEndTick: natural.optional(), readyTick: natural, abilityId: z.string().optional(), delivery: z.enum(['leap', 'cast']).optional() }).strict(),
  ]).optional(),
}).strict().transform(unit => {
  // Absolute deadlines are on a different clock. Resume the current action and start signatures ready.
  delete unit.mana;
  delete unit.partyCooldowns;
  delete unit.attackTicks;
  return unit;
}).refine(unit => unit.hp <= unit.maxHp, 'HP exceeds maximum');
export type Unit = z.infer<typeof unitSchema>;
const effectSchema = z.object({ id: z.string().min(1), sourceId: z.string().min(1), targetId: z.string().min(1), group: z.string().min(1), turnsLeft: natural.optional(), kind: z.enum(['atkBonus', 'atkReduction', 'defReduction', 'damageReduction']), magnitude: finite.nonnegative(), appliedAtTick: natural, expiresAtTick: natural, stackPolicy: z.enum(['strongestRefresh', 'sourceAura']) }).strict();
export type PartyEffect = z.infer<typeof effectSchema>;
const projectileSchema = z.object({ id: z.string().min(1), sourceId: z.string().min(1), sourceSide: z.enum(['hero', 'enemy']), targetId: z.string().min(1), targetSide: z.enum(['hero', 'enemy']), abilityId: z.string().min(1), delivery: z.enum(['homing', 'ground']), basic: z.boolean().optional(), x: finite, speed: finite.positive(), atk: finite.nonnegative(), coefficient: finite.nonnegative(), splashCoefficient: finite.nonnegative().optional(), radius: finite.nonnegative().optional(), centerX: finite.optional(), releasedAtTick: natural, impactNotBeforeTick: natural, expiresAtTick: natural }).strict();
export type PartyProjectile = z.infer<typeof projectileSchema>;
const campaignSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('PUSHING'), stage: stageNumber }).strict(),
  z.object({ kind: z.literal('BOSS_FIGHT'), stage: stageNumber, failedPower: natural, bossLosses: natural }).strict(),
  z.object({ kind: z.literal('FARMING'), stage: stageNumber, failedStage: stageNumber, retryAtTick: natural, failTick: natural.optional(), failedPower: natural, failures: positive }).strict(),
  z.object({ kind: z.literal('BOSS_READY'), stage: stageNumber, bossStage: stageNumber, failedPower: natural, bossLosses: natural }).strict(),
  z.object({ kind: z.literal('COMPLETE'), stage: stageNumber }).strict(),
]);
const progressSchema = z.union([campaignSchema, z.object({
  kind: z.literal('HALL'), stage: stageNumber, hall: hallIdSchema, floor: floorNumber,
  // Zero farms the campaign frontier until the player retries the pinned boss.
  activeFloor: natural.max(CONFIG.halls.gold.length), campaign: campaignSchema,
}).strict()]);
export type Progress = z.infer<typeof progressSchema>;
export const feedRationsSchema = z.object({ type: z.literal('feedRations'), heroId: z.string(), mode: z.enum(['one','next','cap']), size: z.enum(['basic','fine','rich']).optional() }).strict();
export type FeedRations = z.infer<typeof feedRationsSchema>;
export const evolveHeroSchema = z.object({ type: z.literal('evolveHero'), heroId: z.string(), rank: positive.max(6) }).strict();
export type EvolveHero = z.infer<typeof evolveHeroSchema>;
const rankSkillSchema = z.object({ type: z.literal('rankSkill'), heroId: z.string(), rank: positive.max(CONFIG.skillTomes.ranks.length) }).strict();
export type RankSkill = z.infer<typeof rankSkillSchema>;
export const ticketTypeSchema = z.enum(['normal', 'elite']);
export type TicketType = z.infer<typeof ticketTypeSchema>;
export const actionSchema = z.discriminatedUnion('type', [
  feedRationsSchema, evolveHeroSchema, rankSkillSchema,
  z.object({ type: z.literal('claimQuest'), id: z.string(), day: natural }).strict(),
  z.object({ type: z.literal('claimAllQuests'), group: questGroupSchema, day: natural }).strict(),
  z.object({ type: z.literal('openQuests') }).strict(),
  z.object({ type: z.literal('openEvolve') }).strict(),
  z.object({ type: z.literal('setSpeed'), speed: gameSpeedSchema }).strict(),
  z.object({ type: z.literal('skipGuide'), step: natural, all: z.boolean() }).strict(),
  z.object({ type: z.literal('releaseHero'), heroId: z.string() }).strict(),
  z.object({ type: z.literal('buyAltar'), day: natural, refresh: natural, offer: altarOfferSchema }).strict(),
  z.object({ type: z.literal('refreshAltar'), day: natural, refresh: natural }).strict(),
  z.object({ type: z.literal('pinHall'), hall: hallIdSchema, floor: floorNumber }).strict(),
  z.object({ type: z.literal('unpinHall') }).strict(),
  z.object({ type: z.literal('retry') }).strict(),
  z.object({ type: z.literal('pull'), ticket: ticketTypeSchema.optional() }).strict(),
  z.object({ type: z.literal('autoEquip') }).strict(),
  z.object({ type: z.literal('equipRune'), heroId: z.string(), runeId: runeIdSchema }).strict(),
  z.object({ type: z.literal('unequipRune'), heroId: z.string(), slot: runeSlotSchema }).strict(),
  z.object({ type: z.literal('useBestRunes'), heroId: z.string() }).strict(),
  z.object({ type: z.literal('unequipAllRunes'), heroId: z.string() }).strict(),
  z.object({ type: z.literal('enhanceRune'), runeId: runeIdSchema }).strict(),
  z.object({ type: z.literal('autoEnhanceRune'), runeId: runeIdSchema, target: z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(15)]) }).strict(),
  z.object({ type: z.literal('lockRune'), runeId: runeIdSchema, locked: z.boolean() }).strict(),
  z.object({ type: z.literal('salvageRune'), runeId: runeIdSchema }).strict(),
  z.object({ type: z.literal('autoParty'), preset: z.enum(['balanced', 'fastFarm', 'bossSustain']).optional() }).strict(),
  z.object({ type: z.literal('upgrade'), gearId: itemIdSchema }).strict(),
  z.object({ type: z.literal('autoEnhance'), gearId: itemIdSchema, target: z.union([z.literal(3), z.literal(6), z.literal(9), z.literal(12), z.literal(15)]) }).strict(),
  z.object({ type: z.literal('quickEquip'), heroId: z.string() }).strict(),
  z.object({ type: z.literal('unequipAll'), heroId: z.string() }).strict(),
  z.object({ type: z.literal('equip'), heroId: z.string(), gearId: itemIdSchema }).strict(),
  // CR-14-08: keep option 0 or 1 of the oldest pending chest choice; the other is salvaged.
  z.object({ type: z.literal('chooseChest'), keep: z.number().int().min(0).max(1) }).strict(),
  z.object({ type: z.literal('party'), heroIds: z.array(z.string()).length(CONFIG.sim.partySize) }).strict(),
  z.object({ type: z.literal('lock'), gearId: itemIdSchema, locked: z.boolean() }).strict(),
  z.object({ type: z.literal('lockHero'), heroId: z.string(), locked: z.boolean() }).strict(),
]);
export type Action = z.infer<typeof actionSchema>;
export const levelChangeSchema = z.object({ id: z.string(), levelBefore: positive.max(CONFIG.growth.levelCap), levelAfter: positive.max(CONFIG.growth.levelCap) }).strict();
export type LevelChange = z.infer<typeof levelChangeSchema>;
const eventDataSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('spawn'), unitId: z.string(), side: z.enum(['hero', 'enemy']), stage: stageNumber, wave: positive }),
  z.object({ type: z.literal('hit'), attackerId: z.string(), targetId: z.string(), damage: positive, side: z.enum(['hero', 'enemy']), dot: z.boolean().optional(), crit: z.boolean().optional() }),
  z.object({
    type: z.literal('status'), kind: z.enum(['apply', 'refresh', 'stack', 'expire', 'resist', 'skip']),
    statusId: z.string().min(1), targetId: z.string().min(1), sourceId: z.string().min(1),
    turnsLeft: natural, stacks: natural,
  }),
  z.object({ type: z.literal('actionStart'), unitId: z.string(), targetId: z.string(), kind: z.enum(['attack', 'heal']), startTick: natural, impactTick: natural }),
  z.object({ type: z.literal('miss'), unitId: z.string(), targetId: z.string(), kind: z.enum(['attack', 'heal']), reason: z.enum(['target', 'range', 'facing', 'unneeded']) }),
  z.object({ type: z.literal('heal'), sourceId: z.string(), targetId: z.string(), amount: natural }),
  z.object({ type: z.literal('shieldAbsorb'), attackerId: z.string(), targetId: z.string(), providerId: z.string().optional(), amount: positive }),
  z.object({ type: z.literal('guard'), guardianId: z.string(), fromTargetId: z.string(), toTargetId: z.string() }),
  z.object({ type: z.literal('effect'), sourceId: z.string(), targetId: z.string(), effectId: z.string(), group: z.string(), expiresAtTick: natural }),
  z.object({ type: z.literal('projectile'), projectileId: z.string(), sourceId: z.string(), action: z.enum(['release', 'impact', 'expire']) }),
  z.object({ type: z.literal('skill'), unitId: z.string(), skill: z.string() }),
  // A presentation exceeded its cap and was cleared so the turn lock cannot stall the wave.
  z.object({ type: z.literal('presentationForced'), unitId: z.string(), kind: z.enum(['action', 'special']) }).strict(),
  z.object({ type: z.literal('death'), unitId: z.string(), side: z.enum(['hero', 'enemy']) }),
  z.object({ type: z.literal('gold'), amount: finite.int(), total: natural, reason: z.string() }),
  // levels lists only heroes whose level changed; omitted when nobody levelled up.
  z.object({ type: z.literal('xp'), amount: natural, heroIds: z.array(z.string()), levels: z.array(levelChangeSchema).optional() }),
  z.object({ type: z.literal('stage'), stage: stageNumber, mode: z.string() }),
  z.object({ type: z.literal('clear'), stage: stageNumber, hall: hallIdSchema.optional(), first: z.boolean(), durationSeconds: finite.nonnegative() }),
  z.object({ type: z.literal('wave'), stage: stageNumber, wave: positive }),
  z.object({ type: z.literal('loss'), stage: stageNumber, boss: z.boolean() }),
  z.object({ type: z.literal('pinHall'), hall: hallIdSchema, floor: floorNumber }).strict(),
  z.object({ type: z.literal('unpinHall') }).strict(),
  z.object({ type: z.literal('retry'), stage: stageNumber, manual: z.boolean() }),
  z.object({ type: z.literal('pull'), ticket: ticketTypeSchema.optional(), heroId: z.string(), rarity: raritySchema, duplicate: z.boolean(), reward: z.enum(['copy', 'gold', 'tome', 'shards', 'stone']).optional(), pity: z.union([z.boolean(), z.enum(['legend', 'epic', 'newHero']), z.null()]) }),
  z.object({ type: z.literal('gear'), gearId: itemIdSchema, slot: slotSchema, rarity: raritySchema }),
  z.object({ type: z.literal('rune'), runeId: runeIdSchema, slot: runeSlotSchema, rarity: raritySchema }),
  z.object({ type: z.literal('runeSalvage'), runeId: runeIdSchema, gold: natural, reason: z.enum(['manual', 'overflow']) }),
  z.object({ type: z.literal('runeEnhance'), runeId: runeIdSchema, from: natural, to: natural, cost: natural, success: z.boolean() }),
  z.object({ type: z.literal('runeAutoEnhance'), runeId: runeIdSchema, target: natural, from: natural, to: natural, attempts: natural, successes: natural, failures: natural, goldSpent: natural, stop: z.enum(['target', 'max', 'gold', 'safety']) }),
  z.object({ type: z.literal('useBestRunes'), heroId: z.string(), changed: natural, powerDelta: finite.int() }),
  // §19: only emitted when protectEquipped or protectLocked is on, so a flags-off golden stays unchanged.
  z.object({ type: z.literal('salvage'), gearId: itemIdSchema, rarity: raritySchema, slot: slotSchema, gold: natural, reason: z.enum(['overflow', 'incoming']) }),
  // CR-14-08: emitted when a pick-1-of-2 chest resolves (by the player, or auto-picked by score when the queue overflows).
  z.object({ type: z.literal('chestChoice'), options: z.tuple([itemIdSchema, itemIdSchema]), kept: itemIdSchema, rarities: z.tuple([raritySchema, raritySchema]).optional() }),
  z.object({ type: z.literal('upgrade'), gearId: itemIdSchema, level: positive, cost: positive }),
  z.object({ type: z.literal('enhanceAttempt'), gearId: itemIdSchema, from: natural, to: natural, cost: positive, success: z.boolean() }),
  z.object({ type: z.literal('autoEnhance'), gearId: itemIdSchema, target: positive, from: natural, to: natural, attempts: natural, successes: natural, failures: natural, goldSpent: natural, stop: z.enum(['target', 'gold', 'max', 'safety']) }),
  z.object({ type: z.literal('quickEquip'), heroId: z.string(), changed: natural, powerDelta: finite.int() }),
  z.object({ type: z.literal('unequipAll'), heroId: z.string(), changed: natural, blocked: natural }),
  z.object({ type: z.literal('tickets'), amount: positive, total: natural }),
  // seconds = applied (capped) time; rawSeconds = uncapped time away; heroes = every hero that received offline XP.
  z.object({ type: z.literal('offline'), seconds: finite.nonnegative(), rawSeconds: finite.nonnegative(), clears: natural, gold: natural, xp: natural, chests: natural, heroes: z.array(levelChangeSchema),
    // v1.4 CR-14-04/05 (only when their rules are on): Expedition Chests granted and whole offline tickets granted.
    expeditionChests: natural.optional(), tickets: natural.optional() }),
]);
export type EventData = z.infer<typeof eventDataSchema>;
const eventSchema = z.object({ seq: positive, tick: natural, combatTick: natural.optional(), combatEncounter: natural.optional(), data: eventDataSchema }).strict();
export type GameEvent = z.infer<typeof eventSchema>;
export const stateSchema = z.object({
  // Saves from earlier balance passes load under the current config (same rule as balance-v1.2).
  version: z.literal(4), balance: z.union([z.literal(CONFIG.version), z.literal('1.1.0'), z.literal('1.2.0'), z.literal('1.3.0'), z.literal('1.4.0'), z.literal('1.4.1'), z.literal('1.4.2'), z.literal('1.4.3'), z.literal('1.4.4'), z.literal('1.5.0'), z.literal('1.6.0'), z.literal('1.7.0'), z.literal('1.8.0'), z.literal('1.9.0'), z.literal('1.10.0'), z.literal('1.11.0'), z.literal('1.12.0'), z.literal('1.13.0'), z.literal('1.14.0'), z.literal('1.14.1'), z.literal('1.15.0'), z.literal('1.16.0')]).transform(() => CONFIG.version), tick: natural,
  combatRules: z.literal('party-v2'),
  partyPreset: z.enum(['balanced', 'fastFarm', 'bossSustain']).optional(),
  rng: natural.max(0xffffffff), seed: natural.max(0xffffffff), enhanceRng: natural.max(0xffffffff).optional(), runeRng: natural.max(0xffffffff).optional(), runeEnhanceRng: natural.max(0xffffffff).optional(),
  shards: natural.default(0),
  altar: z.object({ day: natural, refresh: natural, sold: z.partialRecord(altarOfferSchema, natural.max(CONFIG.shardAltar.stock)) }).strict().optional(),
  quests: questStateSchema, eliteTickets: natural.default(0),
  /** Live time scale (1x/2x/3x). Presentation only: ticks per real second; offline time is unchanged. */
  speed: gameSpeedSchema.default(1),
  elite: z.object({ pulls: natural, foundLegendary: z.boolean(), rng: natural.max(0xffffffff).optional(),
    pity: natural.max(CONFIG.gacha.pity.guaranteeEpicPlusEvery - 1), newHero: natural.max(V14_DESIGN.gacha.newHeroGuaranteeEvery - 1) }).strict()
    .default(() => ({ pulls: 0, foundLegendary: false, pity: 0, newHero: 0 })),
  gold: natural, tickets: natural, pity: natural.max(CONFIG.gacha.pity.guaranteeEpicPlusEvery - 1),
  halls: hallsSchema.default(() => ({ best: { embers: [], hexes: [] } })),
  materials: materialsSchema.default(emptyMaterials),
  highestCleared: natural.max(CONFIG.stages.length), progress: progressSchema,
  phase: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('battle') }).strict(),
    z.object({ kind: z.literal('farmPad'), settleAtTick: natural, nativeDurationTicks: natural, presentationStartedAtTick: natural.optional() }).strict(),
    z.object({ kind: z.literal('rest'), remainingTicks: natural, next: z.enum(['encounter', 'wave']) }).strict(),
  ]),
  farmClock: z.object({ scale: positive.max(4), minCycleTicks: natural, elapsedTicks: natural, remainder: natural.max(3) }).strict().refine(clock => clock.remainder < clock.scale, 'Invalid unused substep budget').optional(),
  wave: positive.max(CONFIG.runtime.maxCampaignWaves), encounter: positive, stageStartedTick: natural, attemptPower: natural,
  roster: z.array(ownedHeroSchema).max(CONFIG.heroes.length), partyIds: z.array(z.string()).length(CONFIG.sim.partySize),
  inventory: z.array(gearSchema).max(CONFIG.gear.inventoryCap), nextGearId: positive, runes: z.array(runeSchema).max(CONFIG.runes.inventoryCap).default([]), nextRuneId: positive.default(1),
  party: z.array(unitSchema).length(CONFIG.sim.partySize), enemies: z.array(unitSchema).max(CONFIG.runtime.maxEnemiesPerWave),
  partyEffects: z.array(effectSchema).max(512).optional(), projectiles: z.array(projectileSchema).max(256).optional(), nextProjectileId: natural.optional(),
  retryFailures: natural, economyRevision: natural,
  stats: z.object({ clears: natural, losses: natural, retries: natural, bossFailures: natural,
    goldEarned: natural, pulls: natural, chests: natural, offlineClears: natural, offlineSeconds: natural }).strict(),
  metrics: z.object({
    firstAttemptTicks: z.record(z.string(), natural), firstClearTicks: z.record(z.string(), natural),
    fullRosterTick: natural.nullable(), nativeFarmClearSeconds: z.array(finite.nonnegative()).max(CONFIG.idle.avgFarmClearSecWindow).optional(), farmClearSeconds: z.array(finite.nonnegative()).max(CONFIG.idle.avgFarmClearSecWindow),
    farmMinSeconds: finite.nonnegative().nullable(), farmMaxSeconds: finite.nonnegative().nullable(), farmSamples: natural,
    maxNonBossStallSeconds: finite.nonnegative(),
    // §19: equipped items removed by overflow; only written when protection is on (so flags-off goldens stay unchanged).
    salvageEquippedRemoved: natural.optional(),
  }).strict(),
  // v1.4 (CR-14-08/09), optional so 1.3.0 saves load unchanged: unresolved pick-1-of-2 chests (oldest first, ≤ 3)
  // and repeat farm clears since the last farm chest at stage ≥ farmChest.fromStage.
  pendingChoice: z.array(z.tuple([gearSchema, gearSchema])).max(CONFIG.runtime.chestChoiceQueueMax).optional(),
  farmChestDry: natural.optional(),
  // v1.4 CR-14-01/02/03, optional: pulls since the last Legendary, consecutive pulls without a new hero,
  // chest Fortune rolls since the last Legendary gear, and whether a Legendary has dropped yet.
  pityLegendary: natural.max(V14_DESIGN.gacha.legendaryPityEvery - 1).optional(),
  pityNewHero: natural.max(V14_DESIGN.gacha.newHeroGuaranteeEvery - 1).optional(),
  gearSinceLegendary: natural.max(V14_DESIGN.gearPity.legendaryEvery - 1).optional(),
  gearLegendaryFound: z.boolean().optional(),
  // v1.4 CR-14-05, optional: the owed fraction of an offline ticket carried to the next absence (0 ≤ x < 1).
  offlineTicketFrac: finite.nonnegative().lt(1).optional(),
  // Earned offline-rate evidence is absent on older saves and is never inferred from historical metrics.
  encounterFarmContext: encounterFarmContextSchema.optional(),
  farmProofs: z.array(farmProofSchema).max(CONFIG.stages.length + 2 * CONFIG.halls.gold.length).optional(),
  // Continuous idle production survives short visits. Absent is treated as all-zero for prior saves.
  offlineAccrual: z.object({ goldFraction: finite.nonnegative().lt(1), xpFraction: finite.nonnegative().lt(1), clearFraction: finite.nonnegative().lt(1),
    normalChestFraction: finite.nonnegative().lt(1), expeditionChestFraction: finite.nonnegative().lt(1), stageRationFraction: finite.nonnegative().lt(1).optional(), secondsFraction: finite.nonnegative().lt(1) }).strict().optional(),
  eventSeq: natural, eventCounts: z.record(z.string(), natural), events: z.array(eventSchema).max(CONFIG.runtime.eventLogLimit),
}).strict().superRefine((state, context) => {
  const invalid = (message: string): void => context.addIssue({ code: 'custom', message });
  const owned = new Set(state.roster.map(hero => hero.id));
  if (owned.size !== state.roster.length || state.roster.some(hero => !CONFIG.heroes.some(def => def.id === hero.id))) invalid('Invalid roster');
  if (new Set(state.partyIds).size !== CONFIG.sim.partySize || state.partyIds.some(id => !owned.has(id))) invalid('Invalid party');
  if (state.party.some(unit => unit.side !== 'hero') || state.enemies.some(unit => unit.side !== 'enemy')) invalid('Invalid unit side');
  for (const unit of [...state.party, ...state.enemies]) if (unit.hp > 0 && (unit.radius === undefined || unit.speed === undefined || unit.facing === undefined
    || unit.targetId === undefined || unit.moving === undefined || unit.action === undefined)) invalid(`Party unit ${unit.id} is missing combat state`);
  if (state.enemies.some(unit => !isPartyEnemyId(unit.sourceId))) invalid('Invalid enemy');
  if (state.party.some(unit => !owned.has(unit.sourceId))) invalid('Invalid combat party');
  const gearIds = new Set(state.inventory.map(item => item.id));
  if (gearIds.size !== state.inventory.length || state.inventory.some(item => item.id >= itemId(state.seed, state.nextGearId) || !item.id.startsWith(itemId(state.seed, 0).slice(0, 13))
    || item.templateId !== gearTemplateId(item.slot, item.rarity))) invalid('Invalid gear IDs');
  const pendingIds = (state.pendingChoice ?? []).flat().map(item => item.id);
  if (new Set(pendingIds).size !== pendingIds.length || pendingIds.some(id => gearIds.has(id) || id >= itemId(state.seed, state.nextGearId) || !id.startsWith(itemId(state.seed, 0).slice(0, 13)))
    || (state.pendingChoice ?? []).flat().some(item => item.templateId !== gearTemplateId(item.slot, item.rarity))) invalid('Invalid pending chest choice');
  if (state.gearLegendaryFound !== true && state.gearSinceLegendary !== undefined && state.gearSinceLegendary >= V14_DESIGN.gearPity.firstLegendaryBy) invalid('Fortune counter past the first-Legendary guarantee');
  if (state.farmChestDry !== undefined && CONFIG.v14.farmChest && state.farmChestDry >= CONFIG.v14.farmChest.guaranteeEvery) invalid('Farm chest dry run beyond its guarantee');
  const equipped = new Set<string>();
  for (const hero of state.roster) for (const slot of slotSchema.options) {
    const id = hero.equipment[slot];
    if (id !== null) {
      if (equipped.has(id) || !state.inventory.some(item => item.id === id && item.slot === slot)) invalid('Invalid equipment assignment');
      equipped.add(id);
    }
  }
  const runeIds = new Set(state.runes.map(rune => rune.id));
  if (runeIds.size !== state.runes.length) invalid('Duplicate rune IDs');
  if (state.runes.filter(rune => rune.locked).length > CONFIG.runes.lockMax || state.runes.some(rune => !rune.id.startsWith(`run_${state.seed.toString(16).padStart(8,'0')}_`) || parseInt(rune.id.slice(-8),16) >= state.nextRuneId)) invalid('Invalid rune IDs or lock cap');
  const wornRunes = new Set<string>();
  for (const hero of state.roster) for (const [index, id] of (hero.runes ?? emptyRunes()).entries()) if (id) {
    if (wornRunes.has(id) || !state.runes.some(rune => rune.id === id && rune.slot === index + 1)) invalid('Invalid rune assignment');
    wornRunes.add(id);
  }
  const pin = state.progress.kind === 'HALL' ? state.progress : null;
  if (pin && (state.highestCleared < CONFIG.halls[pin.hall].unlockStage || pin.floor > state.halls.best[pin.hall].length + 1
    || pin.activeFloor > pin.floor || pin.stage !== (pin.activeFloor ? CONFIG.halls[pin.hall].stageOffset + pin.activeFloor : state.highestCleared)))
    invalid('Invalid hall floor');
  const progress = state.progress.kind === 'HALL' ? state.progress.campaign : state.progress;
  if ((progress.kind === 'PUSHING' || progress.kind === 'BOSS_FIGHT') && progress.stage !== state.highestCleared + 1) invalid('Push must target next uncleared stage');
  if (progress.kind === 'PUSHING' && stageConfig(progress.stage).isBoss) invalid('Boss must be explicitly started');
  if (progress.kind === 'BOSS_FIGHT' && !stageConfig(progress.stage).isBoss) invalid('Not a boss');
  if (progress.kind === 'FARMING' && (progress.stage !== Math.max(1, state.highestCleared) || progress.failedStage !== state.highestCleared + 1 || stageConfig(progress.failedStage).isBoss)) invalid('Invalid frontier');
  if (progress.kind === 'BOSS_READY' && (progress.stage !== state.highestCleared || progress.bossStage !== state.highestCleared + 1 || !stageConfig(progress.bossStage).isBoss)) invalid('Invalid boss gate');
  if (progress.kind === 'COMPLETE' && state.highestCleared !== CONFIG.stages.length) invalid('Campaign incomplete');
  if (progress.kind === 'FARMING' && progress.failTick !== undefined && progress.failTick > state.tick) invalid('Failure tick cannot be in the future');
  if (state.phase.kind === 'farmPad' && !state.farmClock) invalid('Padding needs a native encounter clock');
  if (state.encounterFarmContext && (state.encounterFarmContext.encounter !== state.encounter
    || state.encounterFarmContext.startedTick > state.tick)) invalid('Pending farm context does not match the current encounter');
  const proofs = state.farmProofs ?? [];
  if (new Set(proofs.map(proof => (proof.hall ?? '') + proof.stage)).size !== proofs.length
    || proofs.some((proof, i) => i > 0 && proof.stage < proofs[i - 1]!.stage)
    || proofs.some(proof => proof.hall ? proof.stage <= CONFIG.halls[proof.hall].stageOffset
      || proof.stage > CONFIG.halls[proof.hall].stageOffset + state.halls.best[proof.hall].length : proof.stage > state.highestCleared))
    invalid('Invalid farm proof stages');
  if (state.farmClock && (pin ? state.farmClock.scale !== 1 : (!(progress.kind === 'FARMING' || progress.kind === 'BOSS_READY' || progress.kind === 'COMPLETE') || progress.stage > state.highestCleared
    || (stageConfig(progress.stage).isBoss && !(progress.kind === 'COMPLETE' && state.farmClock.scale === 1))))) invalid('Tempo clock is only valid for cleared non-boss repeats (or a scale-1 COMPLETE boss repeat, §20)');
  for (const hero of state.roster) heroConfig(hero.id);
});
export type GameState = z.infer<typeof stateSchema>;
/** Seed-derived namespace (pure hash; never draws from the gameplay RNG, so balance sims are unchanged). */
export function itemNamespace(seed: number): string {
  let value = (seed ^ 0x9e3779b9) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b) >>> 0;
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35) >>> 0;
  return ((value ^ (value >>> 16)) >>> 0).toString(16).padStart(8, '0');
}
export function itemId(seed: number, serial: number): ItemId {
  return itemIdSchema.parse(`itm_${itemNamespace(seed)}_${serial.toString(16).padStart(8, '0')}`);
}
/** Fixed-width hex serials make string order equal acquisition order. */
export function compareItemIds(a: ItemId, b: ItemId): number { return a < b ? -1 : a > b ? 1 : 0; }
export function gearTemplateId(slot: Gear['slot'], rarity: Gear['rarity']): string { return `gear.${slot}.${rarity}`; }
/**
 * Event-log fields added after a save format shipped. Older logs get the most faithful values available:
 * an old offline event's raw time away is unknown, so it is its applied seconds; its per-hero levels were never recorded.
 */
export function upgradeEventLog(state: unknown): unknown {
  if (typeof state !== 'object' || state === null || !('events' in state) || !Array.isArray(state.events)) return state;
  const events: unknown[] = state.events.map((event: unknown) => {
    if (typeof event !== 'object' || event === null || !('data' in event) || typeof event.data !== 'object' || event.data === null) return event;
    const data: Record<string, unknown> = { ...event.data };
    if (data.type !== 'offline') return event;
    data.rawSeconds ??= data.seconds; data.heroes ??= [];
    return { ...event, data };
  });
  return { ...state, events };
}
/** Fields that shipped in a save and were later retired; dropped before the strict schema sees them. */
const RETIRED_STATE_KEYS = ['heroSort'] as const;
export function dropRetiredStateKeys(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !RETIRED_STATE_KEYS.some(key => key in value)) return value;
  const copy: Record<string, unknown> = { ...value };
  for (const key of RETIRED_STATE_KEYS) delete copy[key];
  return copy;
}
export function parseState(value: unknown): GameState {
  const state = stateSchema.parse(upgradeEventLog(dropRetiredStateKeys(value)));
  for (const unit of state.party) {
    if (unit.spd === undefined) unit.spd = heroStats(state, state.roster.find(hero => hero.id === unit.sourceId)!).spd;
  }
  for (const unit of state.enemies) unit.spd ??= getPartyEnemyDefinition(unit.sourceId).spd;
  if (value && typeof value === 'object' && !('quests' in value)) {
    state.quests.bestEvolve = Math.max(0, ...state.roster.map(hero => hero.evolve));
  }
  return state;
}
export function cloneState(state: GameState): GameState { return structuredClone(state); }
export function parseAction(value: unknown): Action { return actionSchema.parse(value); }
