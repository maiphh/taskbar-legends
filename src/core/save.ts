import { migrateGuide } from './quests';
import { z } from 'zod';
import { CONFIG, TICK_MS, slotSchema, stageConfig } from '../config';
import { migrateCompletePin } from './game';
import { hallDrops, hallEnemies, hallLabel, rationSizes } from './halls';
import { emptyMaterials, emptyRunes, type HallId } from './model';
import { chest, grantXp, ENHANCE_SEED_XOR } from './economy';
import { emit, goldChange } from './events';
import { cloneState, gearSchema, gearTemplateId, gearV1Schema, itemId, parseState, stateSchema } from './model';
import type { GameState, Gear } from './model';
import { partyWaveKinds } from './party-enemies';
import { partyKillReward, stageClearReward } from './rewards';
import { campaignFarmContext, offlineFarmContext } from './farm-proof';
import { offlineRuneDrops, RUNE_DROP_XOR, RUNE_ENHANCE_XOR } from './runes';

/** What a SaveStore persists: the game state plus the wall-clock bookkeeping for offline catch-up. */
export interface SaveData { savedAtMs: number; remainderMs: number; state: GameState }
const timing = { savedAtMs: z.number().finite().nonnegative(), remainderMs: z.number().nonnegative().lt(TICK_MS) };
const walletSchema = z.object({ eliteTickets: z.number().int().nonnegative().default(0), shards: z.number().int().nonnegative().default(0), gold: z.number().int().nonnegative(), tickets: z.number().int().nonnegative() }).strict();
const LEDGER_KEYS = ['gold', 'tickets', 'eliteTickets', 'shards', 'inventory'] as const;
/**
 * v2 keeps currencies (wallet) and item instances (inventory) outside the rest of the state so each can later move
 * to a server ledger. The remaining state is re-validated as a whole after the parts are joined.
 */
const saveV2Schema = z.object({ format: z.literal('taskbar-legends-save-v2'), ...timing, wallet: walletSchema,
  inventory: z.array(gearSchema), state: z.record(z.string(), z.unknown()) }).strict()
  .refine(save => LEDGER_KEYS.every(key => !(key in save.state)), 'Wallet and inventory belong outside state');
const saveV3Schema = z.object({ format: z.literal('taskbar-legends-save-v3'), ...timing, wallet: walletSchema,
  inventory: z.array(gearSchema), state: z.record(z.string(), z.unknown()) }).strict()
  .refine(save => LEDGER_KEYS.every(key => !(key in save.state)), 'Wallet and inventory belong outside state');
const saveV4Schema = z.object({ format: z.literal('taskbar-legends-save-v4'), ...timing, wallet: walletSchema, inventory: z.array(gearSchema), state: z.record(z.string(), z.unknown()) }).strict()
  .refine(save => LEDGER_KEYS.every(key => !(key in save.state)), 'Wallet and inventory belong outside state');
const equipmentV1Schema = z.object({ weapon: z.number().int().positive().nullable(), armor: z.number().int().positive().nullable(), charm: z.number().int().positive().nullable() }).strict();
const saveV1Schema = z.object({ format: z.literal('taskbar-legends-save-v1'), ...timing,
  state: z.looseObject({ version: z.literal(1), seed: z.number().int().nonnegative().max(0xffffffff), tick: z.number().int().nonnegative(),
    inventory: z.array(gearV1Schema), roster: z.array(z.looseObject({ equipment: equipmentV1Schema })),
    events: z.array(z.looseObject({ data: z.looseObject({ type: z.string() }) })) }) }).strict();
export type SaveV2 = z.infer<typeof saveV4Schema>;

/** Drop retired Essence. A leftover balance becomes the same number of shards. Old pull receipts that named Essence become shard receipts. */
function dropEssence(raw: Record<string, unknown>): Record<string, unknown> {
  const materials = raw.materials && typeof raw.materials === 'object' ? { ...(raw.materials as Record<string, unknown>) } : undefined;
  let shards = typeof raw.shards === 'number' ? raw.shards : 0;
  if (materials && 'essence' in materials) {
    const amount = materials.essence;
    if (typeof amount === 'number' && amount > 0) shards += Math.floor(amount);
    delete materials.essence;
  }
  const events = Array.isArray(raw.events) ? raw.events.map(event => {
    if (!event || typeof event !== 'object' || !('data' in event)) return event;
    const data = (event as { data?: unknown }).data;
    if (!data || typeof data !== 'object' || (data as { reward?: unknown }).reward !== 'essence') return event;
    return { ...(event as object), data: { ...(data as object), reward: 'shards' } };
  }) : raw.events;
  return { ...raw, shards, ...(materials ? { materials } : {}), ...(events ? { events } : {}) };
}
/** Upgrade retired progression fields before the strict v4 state parser runs. */
function migrateProgression(raw: Record<string, unknown>): Record<string, unknown> {
  const cleaned = dropEssence(raw);
  const old = (cleaned.roster as Record<string, unknown>[]).some(hero => 'stars' in hero) || !!(cleaned.materials as Record<string, unknown>)?.acolytes;
  if (!old) return cleaned;
  raw = cleaned;
  const materials = (raw.materials ?? {}) as Record<string, unknown>;
  const counts = (materials.acolytes ?? {}) as Record<string, number>;
  const rations = { basic: 2 * ((counts['1'] ?? 0) + (counts['2'] ?? 0)), fine: (counts['3'] ?? 0) + (counts['4'] ?? 0), rich: (counts['5'] ?? 0) + (counts['6'] ?? 0) };
  const roster = (raw.roster as Record<string, unknown>[]).map(hero => {
    const { stars, pendingStars, anointRank, ...rest } = hero;
    return { ...rest, evolve: anointRank === 3 ? 6 : stars === 6 ? 5 : 0, stones: pendingStars ?? 0 };
  });
  const halls = raw.halls && typeof raw.halls === 'object' ? { ...(raw.halls as Record<string, unknown>) } : undefined;
  if (halls?.fractions && typeof halls.fractions === 'object') {
    const tomes = typeof (halls.fractions as { tomes?: unknown }).tomes === 'number' ? (halls.fractions as { tomes: number }).tomes : 0;
    halls.fractions = { tomes, rations: { basic: 0, fine: 0, rich: 0 } };
  }
  const quests = raw.quests && typeof raw.quests === 'object' ? migrateGuide({ ...(raw.quests as Record<string, unknown>) }) : undefined;
  if (quests) {
    const oldStars = Number(quests.bestStars ?? 0), oldAnoint = Number(quests.bestAnoint ?? 0);
    const courtesy = Math.max(0, ...roster.map(hero => Number(hero.evolve) || 0));
    // 6★ maps to E5 and Anoint III to E6, matching the hero courtesy ranks. Claimed milestone ids move with them.
    quests.bestEvolve = Math.max(oldAnoint === 3 ? 6 : oldStars === 6 ? 5 : 0, courtesy);
    delete quests.bestStars; delete quests.bestAnoint;
    const claimed = Array.isArray(quests.claimed) ? quests.claimed as string[] : [];
    quests.claimed = claimed.map(id => id === 'anoint' ? 'evolve2' : id === 'stars' ? 'evolve6' : id);
  }
  return { ...raw, version: 4, roster, materials: { tomes: materials.tomes ?? 0, rations }, ...(halls ? { halls } : {}), ...(quests ? { quests } : {}) };
}
export function encodeSave(data: SaveData): SaveV2 {
  const { gold, tickets, eliteTickets, shards, inventory, ...rest } = stateSchema.parse(data.state);
  return saveV4Schema.parse({ format: 'taskbar-legends-save-v4', savedAtMs: data.savedAtMs, remainderMs: data.remainderMs,
    wallet: { gold, tickets, eliteTickets, shards }, inventory, state: rest });
}
/** v1 -> v2: deterministic ids from the save's seed and old numeric id; progress, stats and events are kept. */
export function migrateV1(value: unknown): SaveData {
  const save = saveV1Schema.parse(value);
  if (save.state.combatRules !== 'party-v2') throw new Error('This legacy gameplay save is incompatible with the current party runtime. Its raw data was preserved; export the account from the previous version instead.');
  const { seed, tick } = save.state;
  const newId = (old: number) => itemId(seed, old);
  const inventory: Gear[] = save.state.inventory.map(({ id, ...item }) => ({ id: newId(id), templateId: gearTemplateId(item.slot, item.rarity),
    tradeable: false, acquiredAt: { tick, source: 'migration' }, ...item }));
  const roster = save.state.roster.map(hero => ({ ...hero, runes: emptyRunes(), equipment: Object.fromEntries(slotSchema.options.map(slot => {
    const old = hero.equipment[slot]; return [slot, old === null ? null : newId(old)];
  })) }));
  const events = save.state.events.map(event => {
    const gearId = event.data.gearId;
    return typeof gearId === 'number' && (event.data.type === 'gear' || event.data.type === 'upgrade') ? { ...event, data: { ...event.data, gearId: newId(gearId) } } : event;
  });
  const state = migrateCompletePin(parseState(migrateProgression({ ...save.state, version: 4, inventory, roster, events, enhanceRng: (seed ^ ENHANCE_SEED_XOR) >>> 0,
    runeRng: (seed ^ RUNE_DROP_XOR) >>> 0, runeEnhanceRng: (seed ^ RUNE_ENHANCE_XOR) >>> 0 })), save.state);
  return { savedAtMs: save.savedAtMs, remainderMs: save.remainderMs, state };
}
/** Accepts v2 or v1 (migrated). Anything else throws, so a caller never mistakes a bad save for "no save". */
export function decodeSave(value: unknown): SaveData {
  const format = typeof value === 'object' && value !== null && 'format' in value ? value.format : undefined;
  if (format === 'taskbar-legends-save-v1') return migrateV1(value);
  const save = format === 'taskbar-legends-save-v2' ? saveV2Schema.parse(value) : format === 'taskbar-legends-save-v3' ? saveV3Schema.parse(value) : saveV4Schema.parse(value);
  const seed = Number(save.state.seed);
  const roster = Array.isArray(save.state.roster) ? save.state.roster.map(hero => typeof hero === 'object' && hero !== null ? { ...hero, runes: 'runes' in hero ? hero.runes : emptyRunes() } : hero) : save.state.roster;
  const state = migrateCompletePin(parseState(migrateProgression({ ...save.state, version: 4, ...save.wallet, inventory: save.inventory, roster,
    runes: save.state.runes ?? [], nextRuneId: save.state.nextRuneId ?? 1,
    runeRng: save.state.runeRng ?? ((seed ^ RUNE_DROP_XOR) >>> 0), runeEnhanceRng: save.state.runeEnhanceRng ?? ((seed ^ RUNE_ENHANCE_XOR) >>> 0),
    enhanceRng: save.state.enhanceRng ?? ((seed ^ ENHANCE_SEED_XOR) >>> 0) })), save.state);
  return { savedAtMs: save.savedAtMs, remainderMs: save.remainderMs, state };
}
export function makeSave(state: GameState, savedAtMs: number, remainderMs = 0): string {
  return JSON.stringify(encodeSave({ state, savedAtMs, remainderMs }));
}
export function expectedFarmRewards(stageNumber: number, hall?: HallId) {
  const stage = stageConfig(stageNumber);
  const clear = stageClearReward(stageNumber);
  if (hall) {
    const floor = stageNumber - CONFIG.halls[hall].stageOffset;
    return { gold: CONFIG.halls.gold[floor - 1]!, xp: hallEnemies(hall).reduce((sum, id) => sum + partyKillReward(id, stageNumber).xp, clear.xp) };
  }
  let gold = clear.gold, xp = clear.xp;
  for (const [index, wave] of stage.waves.entries()) {
    const original = 'enemies' in wave ? wave.enemies : [wave.boss, ...wave.adds];
    for (const sourceId of partyWaveKinds(stage.index, index + 1, original, stage.isBoss)) {
      const reward = partyKillReward(sourceId, stageNumber); gold += reward.gold; xp += reward.xp;
    }
  }
  return { gold, xp };
}

const FRACTION_EPSILON = 1e-10;
/** Stable integer/remainder split for sums of many small saved contributions. */
function splitWhole(value: number): { whole: number; fraction: number } {
  let whole = Math.floor(value), fraction = value - whole;
  if (fraction < FRACTION_EPSILON) fraction = 0;
  else if (1 - fraction < FRACTION_EPSILON) { whole += 1; fraction = 0; }
  return { whole, fraction };
}
const accrual = (state: GameState) => state.offlineAccrual ?? {
  goldFraction: 0, xpFraction: 0, clearFraction: 0, normalChestFraction: 0, expeditionChestFraction: 0, secondsFraction: 0,
};
export interface OfflineMaterialTotals { basic: number; fine: number; rich: number }
export interface OfflineProjection {
  stage: number; stageId: string; clearSeconds: number; goldPerHour: number; xpPerHour: number;
  rationsPerHour: OfflineMaterialTotals; tomesPerHour: number; runesPerHour: number;
  campaignBaseline: { stage: number; stageId: string; goldPerHour: number; earned: boolean } | null;
  wallClearSeconds: number; earned: boolean; reason: 'no-earned-clear' | 'formation-or-combat-changed' | null;
  chestKind: 'chest' | 'expedition'; secondsUntilNextChest: number; capHours: number; partialRewards: boolean;
}
export interface HallFloorForecast {
  measured: boolean;
  clearSeconds: number;
  goldPerHour: number;
  rationsPerHour: OfflineMaterialTotals;
  tomesPerHour: number;
  vsCampaignGoldPct: number | null;
  vsCampaignStageId: string | null;
}
/** Read-only current rates and chest threshold for Home, Settings, and Halls; uses the same rates as applyOffline. */
export function offlineProjection(state: GameState): OfflineProjection {
  const farm = offlineFarmContext(state), stage = farm.stage, rewards = expectedFarmRewards(stage, farm.hall), seconds = farm.hall ? farm.wallSeconds : farm.nativeSeconds;
  const clearsPerHour = 3600 / seconds;
  const drops = farm.hall ? hallDrops(farm.hall, stage - CONFIG.halls[farm.hall].stageOffset) : null;
  const rationsPerHour: OfflineMaterialTotals = drops
    ? { basic: clearsPerHour * (drops.rations[0] ?? 0), fine: clearsPerHour * (drops.rations[1] ?? 0), rich: clearsPerHour * (drops.rations[2] ?? 0) }
    : { basic: clearsPerHour * CONFIG.heroProgression.stageBasicChance, fine: 0, rich: 0 };
  const tomesPerHour = drops ? clearsPerHour * drops.tomes : 0;
  const runeStage = farm.hall ? state.highestCleared : stage;
  const runesPerHour = state.highestCleared >= CONFIG.runes.unlockStage && runeStage >= CONFIG.runes.unlockStage
    ? clearsPerHour * CONFIG.runes.offlineDropChance : 0;
  let campaignBaseline: OfflineProjection['campaignBaseline'] = null;
  if (state.highestCleared > 0) {
    const camp = campaignFarmContext(state);
    const campStage = camp.earned ? camp.stage : state.highestCleared;
    const campSeconds = camp.earned ? camp.nativeSeconds : CONFIG.idle.avgFarmClearSecDefault;
    const campRewards = expectedFarmRewards(campStage);
    campaignBaseline = {
      stage: campStage,
      stageId: stageConfig(campStage).id,
      goldPerHour: campRewards.gold / campSeconds * 3600 * CONFIG.idle.offlineEfficiency,
      earned: camp.earned,
    };
  }
  const expedition = CONFIG.v14.offline.expeditionChestsPerHour > 0;
  const fraction = expedition ? accrual(state).expeditionChestFraction : accrual(state).normalChestFraction;
  const unitsPerSecond = expedition ? CONFIG.v14.offline.expeditionChestsPerHour / 3600 : 1 / (CONFIG.idle.offlineChestEveryHours * 3600);
  const bank = accrual(state);
  return { stage, stageId: farm.hall ? hallLabel(farm.hall, stage - CONFIG.halls[farm.hall].stageOffset) : stageConfig(stage).id, clearSeconds: seconds,
    goldPerHour: rewards.gold / seconds * 3600 * CONFIG.idle.offlineEfficiency,
    xpPerHour: rewards.xp / seconds * 3600 * CONFIG.idle.offlineEfficiency,
    rationsPerHour, tomesPerHour, runesPerHour, campaignBaseline,
    wallClearSeconds: farm.wallSeconds, earned: farm.earned, reason: farm.reason,
    chestKind: expedition ? 'expedition' : 'chest', secondsUntilNextChest: (1 - fraction) / unitsPerSecond,
    capHours: CONFIG.idle.offlineCapHours, partialRewards: bank.goldFraction > 0 || bank.xpFraction > 0 || bank.clearFraction > 0 || bank.normalChestFraction > 0 || bank.expeditionChestFraction > 0,
  };
}
/** Pure read-only hourly yield forecast for one Reliquary Hall floor, compared against the Campaign baseline. */
export function hallFloorForecast(
  halls: GameState['halls'],
  hall: HallId,
  floor: number,
  campaignBaseline: OfflineProjection['campaignBaseline'],
): HallFloorForecast {
  const recorded = halls.best[hall][floor - 1];
  const measured = typeof recorded === 'number' && Number.isFinite(recorded) && recorded > 0;
  const clearSeconds = measured ? recorded : CONFIG.idle.avgFarmClearSecDefault;
  const clearsPerHour = 3600 / clearSeconds;
  const goldPerHour = CONFIG.halls.gold[floor - 1]! / clearSeconds * 3600 * CONFIG.idle.offlineEfficiency;
  const drops = hallDrops(hall, floor);
  const rationsPerHour: OfflineMaterialTotals = {
    basic: clearsPerHour * (drops.rations[0] ?? 0),
    fine: clearsPerHour * (drops.rations[1] ?? 0),
    rich: clearsPerHour * (drops.rations[2] ?? 0),
  };
  const tomesPerHour = clearsPerHour * drops.tomes;
  const vsCampaignGoldPct = campaignBaseline && campaignBaseline.goldPerHour > 0
    ? Math.round((goldPerHour / campaignBaseline.goldPerHour - 1) * 100)
    : null;
  const vsCampaignStageId = campaignBaseline?.stageId ?? null;
  return { measured, clearSeconds, goldPerHour, rationsPerHour, tomesPerHour, vsCampaignGoldPct, vsCampaignStageId };
}
export function applyOffline(state: GameState, elapsedMs: number) {
  if (!Number.isFinite(elapsedMs)) throw new Error('Invalid elapsed time');
  const farm = offlineFarmContext(state);
  const rawSeconds = Math.max(0, elapsedMs / 1000);
  const seconds = Math.min(rawSeconds, CONFIG.idle.offlineCapHours * 3600);
  const away = CONFIG.v14.offline, expedition = away.expeditionChestsPerHour > 0;
  const extra = { ...(expedition ? { expeditionChests: 0 } : {}), ...(away.ticketRateVsOnline > 0 ? { tickets: 0 } : {}) };
  if (seconds <= 0) return { seconds, rawSeconds, clears: 0, gold: 0, xp: 0, chests: 0,
    rations: { basic: 0, fine: 0, rich: 0 } as OfflineMaterialTotals, tomes: 0, runes: 0, runesSalvaged: 0,
    heroes: state.partyIds.map(id => { const level = state.roster.find(hero => hero.id === id)?.level ?? 1; return { id, levelBefore: level, levelAfter: level }; }),
    stage: farm.stage, earned: farm.earned, farmReason: farm.reason, partialClears: accrual(state).clearFraction, ...extra,
    capped: elapsedMs > CONFIG.idle.offlineCapHours * 3_600_000 };
  const average = farm.hall ? farm.wallSeconds : farm.nativeSeconds;
  const stage = farm.stage;
  const rewards = expectedFarmRewards(stage, farm.hall);
  const clearWork = seconds / average, bank = accrual(state);
  const rations: OfflineMaterialTotals = { basic: 0, fine: 0, rich: 0 };
  let tomes = 0;
  if (farm.hall) {
    const drops = hallDrops(farm.hall, stage - CONFIG.halls[farm.hall].stageOffset);
    const fractions = state.halls.fractions ??= emptyMaterials();
    for (const [index, size] of rationSizes.entries()) {
      const amount = splitWhole(fractions.rations[size] + clearWork * (drops.rations[index] ?? 0));
      state.materials.rations[size] += amount.whole;
      rations[size] = amount.whole;
      fractions.rations[size] = amount.fraction;
    }
    const tomeSplit = splitWhole(fractions.tomes + clearWork * drops.tomes);
    state.materials.tomes += tomeSplit.whole;
    tomes = tomeSplit.whole;
    fractions.tomes = tomeSplit.fraction;
  }
  if (!farm.hall) {
    const ration = splitWhole((bank.stageRationFraction ?? 0) + clearWork * CONFIG.heroProgression.stageBasicChance);
    state.materials.rations.basic += ration.whole;
    rations.basic = ration.whole;
    bank.stageRationFraction = ration.fraction;
  }
  const goldSplit = splitWhole(bank.goldFraction + clearWork * rewards.gold * CONFIG.idle.offlineEfficiency);
  const xpSplit = splitWhole(bank.xpFraction + clearWork * rewards.xp * CONFIG.idle.offlineEfficiency);
  const clearSplit = splitWhole(bank.clearFraction + clearWork);
  const gold = goldSplit.whole, xp = xpSplit.whole, clears = clearSplit.whole;
  const chestKey = expedition ? 'expeditionChestFraction' : 'normalChestFraction';
  const chestUnits = expedition ? seconds / 3600 * away.expeditionChestsPerHour : seconds / (CONFIG.idle.offlineChestEveryHours * 3600);
  const chestSplit = splitWhole(bank[chestKey] + chestUnits);
  const chestMax = expedition ? away.expeditionChestMax : CONFIG.idle.offlineChestMax;
  const chests = Math.min(chestMax, chestSplit.whole);
  state.offlineAccrual = { ...bank, goldFraction: goldSplit.fraction, xpFraction: xpSplit.fraction, clearFraction: clearSplit.fraction,
    [chestKey]: chestSplit.fraction, secondsFraction: splitWhole(bank.secondsFraction + seconds).fraction };
  goldChange(state, gold, 'offline');
  const heroes = xp ? grantXp(state, xp, state.partyIds) : state.partyIds.map(id => { const level = state.roster.find(hero => hero.id === id)?.level ?? 1; return { id, levelBefore: level, levelAfter: level }; });
  for (let index = 0; index < chests; index += 1) chest(state, stage, expedition ? 'expedition' : 'chest');
  const runeDrops = offlineRuneDrops(state, farm.hall ? state.highestCleared : stage, clears);
  const tickets = away.ticketRateVsOnline > 0 ? offlineTickets(state, seconds, away.ticketRateVsOnline, farm.wallSeconds) : null;
  state.stats.offlineClears += clears;
  state.stats.offlineSeconds += splitWhole(bank.secondsFraction + seconds).whole;
  // Offline does not advance open ticks, progression, retry deadlines, or summon tickets.
  const grantExtra = { ...(expedition ? { expeditionChests: chests } : {}), ...(tickets === null ? {} : { tickets }) };
  if (seconds) emit(state, { type: 'offline', seconds, rawSeconds, clears, gold, xp, chests, heroes, ...grantExtra });
  return { seconds, rawSeconds, clears, gold, xp, chests, rations, tomes, runes: runeDrops.kept, runesSalvaged: runeDrops.salvaged, heroes, stage, ...(farm.hall ? { hall: farm.hall } : {}), earned: farm.earned, farmReason: farm.reason, partialClears: clearSplit.fraction, ...grantExtra, capped: elapsedMs > CONFIG.idle.offlineCapHours * 3_600_000 };
}
/** Wall-clock seconds per repeat farm clear (the online ticket clock), over the same sample window as offline clears. */
export function avgWallFarmClearSec(state: GameState): number {
  return offlineFarmContext(state).wallSeconds;
}
/**
 * CR-14-05: owed = t / avgWallFarmClearSec × farmTicketChance × rate + carried fraction; grants floor(owed) and keeps the
 * rest in offlineTicketFrac. Only a whole amount above 0 emits a tickets event. No RNG.
 */
export function offlineTickets(state: GameState, seconds: number, rate: number, wallClearSeconds = avgWallFarmClearSec(state)): number {
  const owed = seconds / wallClearSeconds * CONFIG.rewards.farmTicketChance * rate + (state.offlineTicketFrac ?? 0);
  const whole = Math.floor(owed);
  state.offlineTicketFrac = Math.min(owed - whole, 1 - Number.EPSILON);
  if (whole > 0) { state.tickets += whole; state.economyRevision += 1; emit(state, { type: 'tickets', amount: whole, total: state.tickets }); }
  return whole;
}
/** Applies offline catch-up for the wall-clock time since the save was written. */
export function resumeSave(data: SaveData, nowMs: number) {
  if (!Number.isFinite(nowMs) || nowMs < 0) throw new Error('Invalid current timestamp');
  const state = cloneState(data.state);
  const result = applyOffline(state, Math.max(0, nowMs - data.savedAtMs));
  return { state, ...result, remainderMs: data.remainderMs };
}
export function restoreSave(raw: string, nowMs: number) {
  return resumeSave(decodeSave(JSON.parse(raw)), nowMs);
}
