import { advanceGuide, claimAllQuests, claimQuest, dailyProgress, newQuestState, skipGuide } from './quests';
import { applyAltarAction } from './shard-altar';
import { applySkillRank } from './skill-tomes';
import { applyFeed, applyEvolve } from './hero-progression';
import { CONFIG, stageConfig, stageTimeoutSec, ticksForSeconds } from '../config';
import { beginEncounter, combatTick, spawnWave } from './combat';
import { cancelPartyEncounterEffects, expireFriendlyDeadTargetProjectiles, hasPendingActionPresentation, hasPendingHostileImpact } from './party-combat';
import { autoEnhance, autoEquip, autoParty, blankEquipment, chest, chooseChest, enhance, equip, farmChestRoll, grantXp, partyPower, pull, quickEquip, setLocked, setParty, togglePartyLock, unequipAll, ENHANCE_SEED_XOR } from './economy';
import { emit, goldChange } from './events';
import { cloneState, emptyMaterials, emptyRunes, gearTemplateId, itemId, parseState } from './model';
import type { Action, GameState, HallId } from './model';
import { activeHall, defaultHall, hallLabel, hallStage, rollHallLoot, unlockedFloors } from './halls';
import { normalizeSeed, random } from './rng';
import { stageClearReward } from './rewards';
import { recordSettledFarmClear } from './farm-proof';
import { RUNE_DROP_XOR, RUNE_ENHANCE_XOR, autoEnhanceRune, clearRuneDrop, enhanceRune, equipRune, salvageRune, setRuneLocked, unequipAllRunes, unequipRune, useBestRunes } from './runes';

export function stageName(stage: number): string { return stageConfig(stage).id; }
export function isBoss(stage: number): boolean { return stageConfig(stage).isBoss; }
export function createState(seed = 1, options: { starterGear?: boolean } = {}): GameState {
  const normalized = normalizeSeed(seed);
  const starters = CONFIG.heroes.filter(hero => hero.starter);
  const roster = starters.map(hero => ({ id: hero.id, level: 1, xp: 0, evolve: 0, stones: 0, equipment: blankEquipment(), runes: emptyRunes() }));
  for (const id of ['mw1', 'priest']) if (!roster.some(hero => hero.id === id)) roster.push({ id, level: 1, xp: 0, evolve: 0, stones: 0, equipment: blankEquipment(), runes: emptyRunes() });
  const state: GameState = {
    version: 4, balance: CONFIG.version, tick: 0, rng: normalized, seed: normalized, enhanceRng: (normalized ^ ENHANCE_SEED_XOR) >>> 0, runeRng: (normalized ^ RUNE_DROP_XOR) >>> 0, runeEnhanceRng: (normalized ^ RUNE_ENHANCE_XOR) >>> 0, shards: 0, gold: 0,
    quests: newQuestState(), eliteTickets: 0, speed: 1, elite: { pulls: 0, foundLegendary: false, pity: 0, newHero: 0 },
    tickets: CONFIG.rewards.startingTickets, pity: 0, highestCleared: 0, progress: { kind: 'PUSHING', stage: 1 },
    phase: { kind: 'battle' }, wave: 1, encounter: 0, stageStartedTick: 0, attemptPower: 0,
    combatRules: 'party-v2', partyPreset: 'balanced', roster, partyIds: ['mw2', 'mw1', 'priest'],
    halls: { best: { embers: [], hexes: [] } }, materials: emptyMaterials(),
    inventory: [], nextGearId: 1, runes: [], nextRuneId: 1, party: [], enemies: [], retryFailures: 0, economyRevision: 0,
    stats: { clears: 0, losses: 0, retries: 0, bossFailures: 0, goldEarned: 0, pulls: 0, chests: 0, offlineClears: 0, offlineSeconds: 0 },
    metrics: { firstAttemptTicks: {}, firstClearTicks: {}, fullRosterTick: null, farmClearSeconds: [], farmMinSeconds: null,
      farmMaxSeconds: null, farmSamples: 0, maxNonBossStallSeconds: 0 }, eventSeq: 0, eventCounts: {}, events: [],
  };
  if (options.starterGear !== false) addStarterGear(state);
  beginEncounter(state);
  return parseState(state);
}
/**
 * Party-v2 fresh-account kit: one common weapon (melee DPS), armor (tank) and charm (healer), equipped, so Stash and Upgrades
 * are not empty on a new seed. Deterministic: fixed stage-1 common stats (`gear.mainRoll` is [1, 1]; charm uses the low end of
 * its range), ids from `nextGearId`, no RNG drawn. Only `createState(seed, { starterGear: true })` (the browser/native
 * party preview) calls it; legacy `createState` and its golden output are unchanged.
 */
export function addStarterGear(state: GameState): void {
  const kit = [['mw1', 'weapon'], ['mw2', 'armor'], ['priest', 'charm']] as const, slots = CONFIG.gear.slots;
  for (const [heroId, slot] of kit) {
    const hero = state.roster.find(value => value.id === heroId); if (!hero || hero.equipment[slot]) continue;
    const stats = { hp: 0, atk: 0, def: 0, hpPct: 0, atkPct: 0, speedPct: 0 };
    if (slot === 'weapon') stats.atk = slots.weapon.main.atk;
    if (slot === 'armor') { stats.hp = slots.armor.main.hp; stats.def = slots.armor.main.def; }
    if (slot === 'charm') stats.atkPct = slots.charm.oneOf.atkPct[0] ?? 0;
    const id = itemId(state.seed, state.nextGearId++);
    state.inventory.push({ id, templateId: gearTemplateId(slot, 'common'), tradeable: false, acquiredAt: { tick: state.tick, source: 'starter' },
      slot, rarity: 'common', dropStage: 1, level: 0, spent: 0, stats });
    hero.equipment[slot] = id;
  }
}
function rest(state: GameState, next: 'encounter' | 'wave'): void {
  state.phase = { kind: 'rest', remainingTicks: ticksForSeconds(next === 'wave' ? CONFIG.sim.waveGapSec : CONFIG.sim.stageGapSec), next };
}
function setPin(state: GameState, hall: HallId, floor: number): void {
  const campaign = state.progress.kind === 'HALL' ? state.progress.campaign : state.progress;
  state.progress = { kind: 'HALL', campaign, stage: hallStage(hall, floor), hall, floor, activeFloor: floor };
}

export function migrateCompletePin(state: GameState, previous: unknown): GameState {
  if (state.progress.kind === 'COMPLETE' && previous && typeof previous === 'object' && !('halls' in previous)) {
    const pin = defaultHall(state);
    setPin(state, pin.hall, pin.floor);
    beginEncounter(state);
  }
  return state;
}

export function retry(state: GameState, manual: boolean): void {
  const progress = state.progress;
  if (progress.kind === 'HALL' && manual && progress.activeFloor !== progress.floor) {
    setPin(state, progress.hall, progress.floor);
  } else if (progress.kind === 'FARMING') {
    state.progress = { kind: 'PUSHING', stage: progress.failedStage };
  } else if (progress.kind === 'BOSS_READY' && manual) {
    state.progress = { kind: 'BOSS_FIGHT', stage: progress.bossStage, failedPower: progress.failedPower, bossLosses: progress.bossLosses };
  } else return;
  state.stats.retries += 1;
  emit(state, { type: 'retry', stage: state.progress.stage, manual });
  beginEncounter(state);
}
function lose(state: GameState): void {
  const progress = state.progress;
  const boss = progress.kind === 'BOSS_FIGHT' || !!activeHall(progress);
  state.stats.losses += 1;
  if (boss) state.stats.bossFailures += 1;
  emit(state, { type: 'loss', stage: progress.stage, boss });
  if (progress.kind === 'HALL') {
    progress.activeFloor = Math.max(0, progress.activeFloor - 1);
    progress.stage = progress.activeFloor ? hallStage(progress.hall, progress.activeFloor) : state.highestCleared;
  } else if (progress.kind === 'BOSS_FIGHT') state.progress = { kind: 'BOSS_READY', stage: state.highestCleared, bossStage: progress.stage,
    failedPower: state.attemptPower, bossLosses: progress.bossLosses + 1 };
  else if (progress.kind === 'PUSHING') {
    state.retryFailures += 1;
    const backoff = CONFIG.progression.retryBackoff[Math.min(state.retryFailures - 1, CONFIG.progression.retryBackoff.length - 1)] ?? CONFIG.progression.retryIntervalSec;
    state.progress = { kind: 'FARMING', stage: Math.max(1, state.highestCleared), failedStage: progress.stage,
      retryAtTick: state.tick + ticksForSeconds(backoff), failTick: state.tick, failedPower: state.attemptPower, failures: state.retryFailures };
  }
  delete state.farmClock;
  delete state.encounterFarmContext;
  rest(state, 'encounter');
}
function awardClear(state: GameState, duration: number, nativeDuration = duration): void {
  const stage = stageConfig(state.progress.stage);
  // At this point the full encounter is settled (including farmPad); record immutable
  // entry stats before XP, drops, or progression mutate the current account.
  recordSettledFarmClear(state, stage.index, duration, nativeDuration);
  const hall = activeHall(state.progress);
  if (hall) {
    const times = state.halls.best[hall.hall];
    const previous = times[hall.activeFloor - 1];
    times[hall.activeFloor - 1] = Math.min(previous ?? Infinity, duration);
    goldChange(state, CONFIG.halls.gold[hall.activeFloor - 1]!, 'hall clear');
    grantXp(state, stageClearReward(stage.index).xp);
    if (rollHallLoot(state, hall.hall, hall.activeFloor)) {
      state.tickets++; state.economyRevision++;
      emit(state, { type: 'tickets', amount: 1, total: state.tickets });
    }
    dailyProgress(state, 'halls');
    clearRuneDrop(state, state.highestCleared, false);
    state.stats.clears++;
    emit(state, { type: 'clear', stage: stage.index, hall: hall.hall, first: previous === undefined, durationSeconds: duration });
    return;
  }
  const first = state.progress.kind === 'PUSHING' || state.progress.kind === 'BOSS_FIGHT';
  const reward = stageClearReward(stage.index);
  goldChange(state, reward.gold, 'clear');
  grantXp(state, reward.xp);
  // Separate deterministic clear roll; combat and gear RNG streams are untouched.
  const rationRoll = (Math.imul(state.seed ^ stage.index, 0x9e3779b1) ^ Math.imul(state.tick, 0x85ebca6b)) >>> 0;
  if (rationRoll / 0x100000000 < CONFIG.heroProgression.stageBasicChance) state.materials.rations.basic++;
  advanceGuide(state, 'battle');
  dailyProgress(state, 'clears');
  state.stats.clears += 1;
  emit(state, { type: 'clear', stage: stage.index, first, durationSeconds: duration });
  if (first) state.highestCleared = stage.index;
  clearRuneDrop(state, stage.index, first);
  if (first) {
    state.highestCleared = stage.index; state.retryFailures = 0;
    state.metrics.firstClearTicks[String(stage.index)] ??= state.tick;
    if (!stage.isBoss) {
      const start = state.metrics.firstAttemptTicks[String(stage.index)] ?? state.tick;
      state.metrics.maxNonBossStallSeconds = Math.max(state.metrics.maxNonBossStallSeconds, (state.tick - start) / CONFIG.sim.ticksPerSecond);
    }
    if (CONFIG.rewards.firstClearChest) chest(state, stage.index);
    state.tickets += stage.firstClearTickets; state.economyRevision += 1;
    // A 0-ticket stage grants nothing, so it logs nothing (the tickets event keeps amount: positive).
    if (stage.firstClearTickets > 0) emit(state, { type: 'tickets', amount: stage.firstClearTickets, total: state.tickets });
    if (stage.index === CONFIG.stages.length) {
      state.progress = { kind: 'COMPLETE', stage: stage.index };
      const pin = defaultHall(state);
      setPin(state, pin.hall, pin.floor);
    }
    else if (isBoss(stage.index + 1)) state.progress = { kind: 'BOSS_READY', stage: stage.index, bossStage: stage.index + 1, failedPower: 0, bossLosses: 0 };
    else state.progress = { kind: 'PUSHING', stage: stage.index + 1 };
  } else {
    if (state.farmClock || state.metrics.nativeFarmClearSeconds) {
      state.metrics.nativeFarmClearSeconds ??= [...state.metrics.farmClearSeconds];
      state.metrics.nativeFarmClearSeconds.push(nativeDuration);
      if (state.metrics.nativeFarmClearSeconds.length > CONFIG.idle.avgFarmClearSecWindow) state.metrics.nativeFarmClearSeconds.shift();
    }
    state.metrics.farmClearSeconds.push(duration);
    if (state.metrics.farmClearSeconds.length > CONFIG.idle.avgFarmClearSecWindow) state.metrics.farmClearSeconds.shift();
    state.metrics.farmMinSeconds = Math.min(state.metrics.farmMinSeconds ?? duration, duration);
    state.metrics.farmMaxSeconds = Math.max(state.metrics.farmMaxSeconds ?? duration, duration);
    state.metrics.farmSamples += 1;
    farmChestRoll(state, stage.index);
    if (random(state) < CONFIG.rewards.farmTicketChance) { state.tickets += 1; state.economyRevision += 1; emit(state, { type: 'tickets', amount: 1, total: state.tickets }); }
  }
}
function win(state: GameState): void {
  const stage = stageConfig(state.progress.stage);
  if (!activeHall(state.progress) && state.wave < stage.waves.length) { state.wave += 1; rest(state, 'wave'); return; }
  const clock = state.farmClock;
  if (clock) {
    const gapTicks = ticksForSeconds(CONFIG.sim.stageGapSec);
    state.phase = { kind: 'farmPad', settleAtTick: Math.max(state.tick + gapTicks, state.stageStartedTick + clock.minCycleTicks),
      nativeDurationTicks: clock.elapsedTicks + gapTicks, presentationStartedAtTick: state.tick };
    return;
  }
  awardClear(state, (state.tick - state.stageStartedTick) / CONFIG.sim.ticksPerSecond + CONFIG.sim.stageGapSec);
  rest(state, 'encounter');
}
function inferredFailTick(state: GameState): number {
  const progress = state.progress;
  if (progress.kind !== 'FARMING') return state.tick;
  const backoff = CONFIG.progression.retryBackoff[Math.min(progress.failures - 1, CONFIG.progression.retryBackoff.length - 1)] ?? CONFIG.progression.retryIntervalSec;
  return progress.failTick ?? Math.min(state.tick, Math.max(0, progress.retryAtTick - ticksForSeconds(backoff)));
}
function powerRetry(state: GameState): void {
  const progress = state.progress;
  if (progress.kind === 'FARMING' && state.tick >= inferredFailTick(state) + CONFIG.progression.powerGainRetryMinSec * CONFIG.sim.ticksPerSecond
    && partyPower(state) >= progress.failedPower * (1 + CONFIG.progression.powerGainRetryPct)) retry(state, false);
}
export function input(state: GameState, action: Action): void {
  switch (action.type) {
    case 'claimQuest': claimQuest(state, action.id, action.day); return;
    case 'claimAllQuests': claimAllQuests(state, action.group, action.day); return;
    case 'openQuests': advanceGuide(state, 'journal'); return;
    case 'openEvolve': advanceGuide(state, 'evolve'); return;
    case 'setSpeed': state.speed = action.speed; return;
    case 'skipGuide': skipGuide(state, action.step, action.all); return;
    case 'releaseHero': case 'buyAltar': case 'refreshAltar': applyAltarAction(state, action); return;
    case 'rankSkill': applySkillRank(state, action); return;
    case 'feedRations': if (applyFeed(state, action)) powerRetry(state); return;
    case 'evolveHero': if (applyEvolve(state, action)) powerRetry(state); return;
    case 'pinHall':
      if (!Number.isInteger(action.floor) || action.floor < 1 || action.floor > unlockedFloors(state, action.hall)) return;
      if (state.progress.kind === 'HALL' && state.progress.hall === action.hall && state.progress.activeFloor === action.floor && state.progress.floor === action.floor) return;
      setPin(state, action.hall, action.floor);
      beginEncounter(state); return;
    case 'unpinHall':
      if (state.progress.kind !== 'HALL') return;
      state.progress = state.progress.campaign;
      beginEncounter(state); return;
    case 'retry': retry(state, true); return;
    case 'pull': pull(state, action.ticket); powerRetry(state); return;
    case 'autoEquip': autoEquip(state); powerRetry(state); return;
    case 'equipRune': equipRune(state, action.heroId, action.runeId); powerRetry(state); return;
    case 'unequipRune': unequipRune(state, action.heroId, action.slot); powerRetry(state); return;
    case 'useBestRunes': useBestRunes(state, action.heroId); powerRetry(state); return;
    case 'unequipAllRunes': unequipAllRunes(state, action.heroId); powerRetry(state); return;
    case 'enhanceRune': enhanceRune(state, action.runeId); powerRetry(state); return;
    case 'autoEnhanceRune': autoEnhanceRune(state, action.runeId, action.target); powerRetry(state); return;
    case 'lockRune': setRuneLocked(state, action.runeId, action.locked); return;
    case 'salvageRune': salvageRune(state, action.runeId); return;
    case 'autoParty': autoParty(state, action.preset); powerRetry(state); return;
    case 'lockHero': togglePartyLock(state, action.heroId, action.locked); return;
    case 'upgrade': enhance(state, action.gearId); powerRetry(state); return;
    case 'autoEnhance': autoEnhance(state, action.gearId, action.target); powerRetry(state); return;
    case 'quickEquip': quickEquip(state, action.heroId); powerRetry(state); return;
    case 'unequipAll': unequipAll(state, action.heroId); powerRetry(state); return;
    case 'equip': equip(state, action.heroId, action.gearId); powerRetry(state); return;
    case 'party': setParty(state, action.heroIds); powerRetry(state); return;
    case 'chooseChest': chooseChest(state, action.keep); powerRetry(state); return;
    case 'lock': setLocked(state, action.gearId, action.locked); return;
    default: { const exhaustive: never = action; return exhaustive; }
  }
}
function encounterSubstep(state: GameState): void {
  if (state.phase.kind === 'rest') {
    state.phase.remainingTicks -= 1;
    if (state.phase.remainingTicks <= 0) spawnWave(state);
    return;
  }
  if (state.phase.kind !== 'battle') return;
  if (state.enemies.every(enemy => enemy.hp <= 0)) {
    expireFriendlyDeadTargetProjectiles(state);
    combatTick(state, false);
    if (state.party.every(hero => hero.hp <= 0)) { cancelPartyEncounterEffects(state); lose(state); return; }
    if (!hasPendingHostileImpact(state) && !hasPendingActionPresentation(state)) win(state);
    return;
  }
  const timeoutSec = activeHall(state.progress) ? CONFIG.halls.timeoutSec : stageTimeoutSec(state.progress.stage);
  const elapsed = state.farmClock?.elapsedTicks ?? state.tick - state.stageStartedTick;
  const timedOut = timeoutSec !== null && elapsed >= ticksForSeconds(timeoutSec);
  if (timedOut && !hasPendingActionPresentation(state)) { lose(state); return; }
  combatTick(state, !timedOut);
  if (state.party.every(hero => hero.hp <= 0)) { cancelPartyEncounterEffects(state); lose(state); }
  else if (state.enemies.every(enemy => enemy.hp <= 0)) {
    expireFriendlyDeadTargetProjectiles(state);
    if (!hasPendingHostileImpact(state) && !hasPendingActionPresentation(state)) win(state);
  }
}
function tick(state: GameState): void {
  state.tick += 1;
  const progress = state.progress;
  if (progress.kind === 'FARMING' && state.tick >= progress.retryAtTick) retry(state, false);
  powerRetry(state);
  if (state.phase.kind === 'farmPad') {
    if (state.tick >= state.phase.settleAtTick) {
      const nativeSeconds = state.phase.nativeDurationTicks / CONFIG.sim.ticksPerSecond;
      awardClear(state, (state.tick - state.stageStartedTick) / CONFIG.sim.ticksPerSecond, nativeSeconds);
      powerRetry(state);
      // A power retry already started its push; do not spawn it twice.
      if (state.phase.kind === 'farmPad') beginEncounter(state);
    }
    return;
  }
  if (state.phase.kind === 'rest' && state.phase.next === 'encounter') {
    state.phase.remainingTicks -= 1;
    if (state.phase.remainingTicks <= 0) beginEncounter(state);
    return;
  }
  const farmScale = state.farmClock?.scale ?? 1;
  const readableBeat = state.phase.kind === 'battle' || (state.phase.kind === 'rest' && state.phase.next === 'wave');
  const scale = readableBeat ? 1 : farmScale;
  for (let substep = 0; substep < scale; substep += 1) {
    if (state.farmClock) { state.farmClock.remainder = scale - substep - 1; state.farmClock.elapsedTicks += 1; }
    encounterSubstep(state);
    if (state.phase.kind !== 'battle' && !(state.phase.kind === 'rest' && state.phase.next === 'wave')) break;
  }
  powerRetry(state);
}
// Mutates only the provided JSON state; never reads a clock, DOM, asset or global RNG.
export function step(state: GameState, ticks = 1): GameState {
  if (!Number.isSafeInteger(ticks) || ticks < 0 || ticks > CONFIG.runtime.maxStepTicks) throw new Error(`Ticks must be an integer from 0 to ${CONFIG.runtime.maxStepTicks}`);
  for (let i = 0; i < ticks; i += 1) tick(state);
  return state;
}
export function snapshot(state: GameState): string { return JSON.stringify(parseState(state)); }
export function load(snapshotValue: unknown): GameState {
  const value: unknown = typeof snapshotValue === 'string' ? JSON.parse(snapshotValue) : snapshotValue;
  return migrateCompletePin(cloneState(parseState(value)), value);
}
export function bossSecondsRemaining(state: GameState): number | null {
  // farmPad only reaches a boss stage via the §20 COMPLETE repeat pad; like the stage rest, it shows no countdown.
  const timeoutSec = activeHall(state.progress) ? CONFIG.halls.timeoutSec : stageTimeoutSec(state.progress.stage);
  if (timeoutSec === null || state.phase.kind === 'farmPad' || (state.phase.kind === 'rest' && state.phase.next === 'encounter')) return null;
  return Math.max(0, Math.ceil(timeoutSec - (state.tick - state.stageStartedTick) / CONFIG.sim.ticksPerSecond));
}
export function statusText(state: GameState): string {
  const progress = state.progress;
  switch (progress.kind) {
    case 'HALL': return progress.activeFloor === progress.floor ? `Farming ${hallLabel(progress.hall, progress.floor)}` : `${hallLabel(progress.hall, progress.floor)} · tap to retry`;
    case 'PUSHING': return `Pushing ${stageName(progress.stage)}`;
    case 'BOSS_FIGHT': return `Boss ${stageName(progress.stage)}!`;
    case 'BOSS_READY': return `Boss ${stageName(progress.bossStage)} ${progress.bossLosses ? 'failed, tap to retry' : 'ready, click to fight'}`;
    case 'COMPLETE': return `Campaign clear · Farming ${stageName(progress.stage)}`;
    case 'FARMING': {
      const seconds = Math.max(0, Math.ceil((progress.retryAtTick - state.tick) / CONFIG.sim.ticksPerSecond));
      return `Farming ${stageName(progress.stage)}, next try in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    }
    default: { const exhaustive: never = progress; return exhaustive; }
  }
}
export function summary(state: GameState) {
  const hall = activeHall(state.progress);
  return { balanceVersion: state.balance, tick: state.tick, simulatedOpenSeconds: state.tick / CONFIG.sim.ticksPerSecond, seed: state.seed,
    stage: hall ? hallLabel(hall.hall, hall.activeFloor) : stageName(state.progress.stage), highestCleared: state.highestCleared ? stageName(state.highestCleared) : null,
    status: statusText(state), gold: state.gold, tickets: state.tickets, partyPower: partyPower(state),
    ownedHeroes: state.roster.length, inventory: state.inventory.length,
    party: state.partyIds.map(id => { const hero = state.roster.find(hero => hero.id === id); return { id, level: hero?.level, evolve: hero?.evolve }; }),
    progress: { ...state.progress }, stats: { ...state.stats }, metrics: structuredClone(state.metrics), totalEvents: state.eventSeq };
}
