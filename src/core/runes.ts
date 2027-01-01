import { CONFIG, raritySchema, runeSetSchema, runeStatSchema, type RuneSet, type RuneSlot, type RuneStat } from '../config';
import { dailyProgress } from './quests';
import { emit, goldChange } from './events';
import { emptyRunes, runeIdSchema, type GameState, type OwnedHero, type Rune, type RuneId } from './model';
import { random, type RandomState } from './rng';
import { displayPower } from './power';
import { heroStats } from './economy';
import { ENHANCE_TARGETS, runAutoEnhance } from './enhancement';

export const RUNE_DROP_XOR = 0x72756e65;
export const RUNE_ENHANCE_XOR = 0x51a3bf27;
export const RUNE_MAIN_SHORT: Record<RuneStat, string> = {
  atk: 'ATK', hp: 'HP', def: 'DEF', spd: 'SPD',
  atkPct: 'ATK%', hpPct: 'HP%', defPct: 'DEF%',
  critChance: 'CRIT', critDamage: 'CDMG',
};
export function runeMainShort(stat: RuneStat): string { return RUNE_MAIN_SHORT[stat]; }
export function runeSlotMainStats(slot: RuneSlot): RuneStat[] {
  return Object.keys(CONFIG.runes.mainBySlot[String(slot)] ?? {}) as RuneStat[];
}
export interface RuneDrawerFilterOptions {
  freeOnly?: boolean;
  mainStat?: RuneStat | 'all';
}
export type RuneHeroStats = ReturnType<typeof heroStats>;
export interface RuneSetDelta {
  set: RuneSet;
  beforeCount: number;
  afterCount: number;
  gained2pc: boolean;
  lost2pc: boolean;
  gained4pc: boolean;
  lost4pc: boolean;
}
export interface RuneComparisonSnapshot {
  stats: RuneHeroStats;
  power: number;
  sets: Record<RuneSet, number>;
}
export interface RuneComparison {
  before: RuneComparisonSnapshot;
  after: RuneComparisonSnapshot;
  delta: {
    power: number;
    maxHp: number;
    atk: number;
    def: number;
    spd: number;
    critChance: number;
    critDamage: number;
  };
  setChanges: RuneSetDelta[];
}
const round = (n: number) => Math.round(n * 1000) / 1000;
const slots = [1, 2, 3, 4, 5, 6] as const;
const statKeys = runeStatSchema.options;
export const runeShape = (slot: number) => slot % 3 === 1 ? 'pebble' : slot % 3 === 2 ? 'tablet' : 'hex';
export const runeIcon = (rune: Rune) => `assets/runes/${rune.set}-${runeShape(rune.slot)}-${rune.rarity}.png`;
export const runeId = (seed: number, serial: number): RuneId => runeIdSchema.parse(`run_${(seed >>> 0).toString(16).padStart(8, '0')}_${serial.toString(16).padStart(8, '0')}`);
export function runeSlots(hero: OwnedHero) { return hero.runes ?? emptyRunes(); }
export function wornBy(state: Pick<GameState, 'roster'>, id: RuneId) { return state.roster.find(hero => runeSlots(hero).includes(id)); }
function draw(state: GameState, enhance = false): number {
  const key = enhance ? 'runeEnhanceRng' : 'runeRng';
  const stream: RandomState = { rng: state[key] ?? ((state.seed ^ (enhance ? RUNE_ENHANCE_XOR : RUNE_DROP_XOR)) >>> 0) };
  const value = random(stream); state[key] = stream.rng; return value;
}
function range(state: GameState, [lo, hi]: readonly [number, number], enhance = false) { return round(lo + draw(state, enhance) * (hi - lo)); }
function choose<T>(state: GameState, values: readonly T[], enhance = false): T { return values[Math.floor(draw(state, enhance) * values.length)]!; }
function rarity(state: GameState) {
  const roll = draw(state); let sum = 0;
  for (const value of raritySchema.options) { sum += CONFIG.runes.rarityOdds[value]; if (roll < sum) return value; }
  return 'legendary';
}
function newSub(state: GameState, rune: Rune, enhance: boolean): Rune['subs'][number] | null {
  const eligible = statKeys.filter(stat => CONFIG.runes.subRoll[stat] && stat !== rune.main.stat && !rune.subs.some(sub => sub.stat === stat));
  if (!eligible.length) return null;
  const stat = choose(state, eligible, enhance);
  return { stat, value: range(state, CONFIG.runes.subRoll[stat]!, enhance), rolls: 1 };
}
export function rollRune(state: GameState, stage: number): Rune {
  const slot = choose(state, slots), set = choose(state, runeSetSchema.options), quality = rarity(state);
  const choices = Object.entries(CONFIG.runes.mainBySlot[String(slot)]!) as [RuneStat, [number, number]][];
  const [stat, limits] = choose(state, choices);
  const flat = stat === 'atk' || stat === 'hp' || stat === 'def' || stat === 'spd';
  const scale = CONFIG.runes.rarityMult[quality] * (flat && stat !== 'spd' ? 1 + CONFIG.runes.flatStageGrowth * (stage - 1) : 1);
  const rune: Rune = { id: runeId(state.seed, state.nextRuneId++), set, slot, rarity: quality, level: 0,
    main: { stat, value: round(range(state, limits) * scale) }, subs: [], locked: false, dropStage: stage, spent: 0 };
  for (let i = 0; i < CONFIG.runes.startingSubs[quality]; i++) { const sub = newSub(state, rune, false); if (sub) rune.subs.push(sub); }
  return rune;
}
export function runeMainValue(rune: Rune, level = rune.level) { return round(rune.main.value * (1 + CONFIG.runes.mainPerLevel * level)); }
export function runeScore(rune: Rune) {
  const weights: Record<RuneStat, number> = { atk: 6, hp: 1, def: 4, spd: 8, atkPct: 350, hpPct: 300, defPct: 220, critChance: 280, critDamage: 120 };
  return runeMainValue(rune) * weights[rune.main.stat] + rune.subs.reduce((sum, sub) => sum + sub.value * weights[sub.stat], 0);
}
export function runeProjectedPower(state: Pick<GameState, 'inventory'|'runes'>, hero: OwnedHero, rune: Rune): number {
  const preview = { ...hero, runes: [...runeSlots(hero)] as NonNullable<OwnedHero['runes']> };
  preview.runes[rune.slot - 1] = rune.id;
  return displayPower(state, preview);
}
export function runeDrawerItems(
  state: Pick<GameState, 'inventory' | 'runes'> & Partial<Pick<GameState, 'roster'>>,
  hero: OwnedHero,
  slot: RuneSlot,
  set: RuneSet | 'all' = 'all',
  options?: RuneDrawerFilterOptions,
) {
  const freeOnly = options?.freeOnly === true;
  const mainStat = options?.mainStat ?? 'all';
  const roster = state.roster ?? [];
  return state.runes.filter(rune =>
    rune.slot === slot
    && (set === 'all' || rune.set === set)
    && (mainStat === 'all' || rune.main.stat === mainStat)
    && (!freeOnly || !wornBy({ roster }, rune.id)),
  ).sort((a, b) => raritySchema.options.indexOf(b.rarity) - raritySchema.options.indexOf(a.rarity) || b.level - a.level
    || runeProjectedPower(state, hero, b) - runeProjectedPower(state, hero, a) || a.id.localeCompare(b.id));
}
export function compareRune(state: Pick<GameState, 'inventory' | 'runes'>, hero: OwnedHero, rune: Rune): RuneComparison {
  const currentSlots = runeSlots(hero);
  const beforeStats = heroStats(state, hero);
  const beforePower = displayPower(state, hero);
  const beforeSets = activeRuneSets(state, hero);
  const before: RuneComparisonSnapshot = { stats: beforeStats, power: beforePower, sets: beforeSets };
  if (currentSlots[rune.slot - 1] === rune.id) {
    return {
      before,
      after: { stats: { ...beforeStats }, power: beforePower, sets: { ...beforeSets } },
      delta: { power: 0, maxHp: 0, atk: 0, def: 0, spd: 0, critChance: 0, critDamage: 0 },
      setChanges: [],
    };
  }
  const nextRunes = [...currentSlots] as NonNullable<OwnedHero['runes']>;
  nextRunes[rune.slot - 1] = rune.id;
  const preview: OwnedHero = { ...hero, runes: nextRunes };
  const afterStats = heroStats(state, preview);
  const afterPower = displayPower(state, preview);
  const afterSets = activeRuneSets(state, preview);
  const after: RuneComparisonSnapshot = { stats: afterStats, power: afterPower, sets: afterSets };
  const roundPct = (value: number) => {
    const rounded = Math.round(value * CONFIG.runtime.percentPrecision) / CONFIG.runtime.percentPrecision;
    return Math.abs(rounded) < 1e-6 ? 0 : rounded;
  };
  const delta = {
    power: afterPower - beforePower,
    maxHp: afterStats.maxHp - beforeStats.maxHp,
    atk: afterStats.atk - beforeStats.atk,
    def: afterStats.def - beforeStats.def,
    spd: afterStats.spd - beforeStats.spd,
    critChance: roundPct(afterStats.critChance - beforeStats.critChance),
    critDamage: roundPct(afterStats.critDamage - beforeStats.critDamage),
  };
  const setChanges: RuneSetDelta[] = [];
  for (const set of runeSetSchema.options) {
    const beforeCount = beforeSets[set];
    const afterCount = afterSets[set];
    if (beforeCount === afterCount) continue;
    setChanges.push({
      set,
      beforeCount,
      afterCount,
      gained2pc: beforeCount < 2 && afterCount >= 2,
      lost2pc: beforeCount >= 2 && afterCount < 2,
      gained4pc: beforeCount < 4 && afterCount >= 4,
      lost4pc: beforeCount >= 4 && afterCount < 4,
    });
  }
  return { before, after, delta, setChanges };
}
export function runeSalvageGold(rune: Rune) { return Math.round(CONFIG.runes.salvageBaseGold * CONFIG.runes.rarityMult[rune.rarity] + rune.spent * CONFIG.runes.salvageSpentFraction); }
export function salvageRune(state: GameState, id: RuneId, reason: 'manual' | 'overflow' = 'manual') {
  const index = state.runes.findIndex(rune => rune.id === id); if (index < 0) return false;
  const rune = state.runes[index]!; if (rune.locked || wornBy(state, id)) return false;
  state.runes.splice(index, 1);
  const gold = runeSalvageGold(rune); goldChange(state, gold, 'rune salvage');
  emit(state, { type: 'runeSalvage', runeId: id, gold, reason }); state.economyRevision++;
  return true;
}
export function addRune(state: GameState, stage: number): Rune {
  const rune = rollRune(state, stage);
  if (state.runes.length >= CONFIG.runes.inventoryCap) {
    const worst = state.runes.filter(value => !value.locked && !wornBy(state, value.id)).sort((a,b) => runeScore(a) - runeScore(b) || a.id.localeCompare(b.id))[0];
    if (!worst || runeScore(rune) <= runeScore(worst)) {
      const gold = runeSalvageGold(rune); goldChange(state, gold, 'rune overflow');
      emit(state, { type: 'runeSalvage', runeId: rune.id, gold, reason: 'overflow' }); return rune;
    }
    salvageRune(state, worst.id, 'overflow');
  }
  state.runes.push(rune); emit(state, { type: 'rune', runeId: rune.id, slot: rune.slot, rarity: rune.rarity }); state.economyRevision++;
  return rune;
}
export function clearRuneDrop(state: GameState, stage: number, first: boolean) {
  if (stage < CONFIG.runes.unlockStage || state.highestCleared < CONFIG.runes.unlockStage) return;
  if (first) for (let i = 0; i < CONFIG.runes.firstClearCount; i++) addRune(state, stage);
  else if (draw(state) < CONFIG.runes.farmDropChance) addRune(state, stage);
}
export function offlineRuneDrops(state: GameState, stage: number, clears: number) {
  if (state.highestCleared < CONFIG.runes.unlockStage || stage < CONFIG.runes.unlockStage) return 0;
  let count = 0;
  for (let i = 0; i < clears; i++) if (draw(state) < CONFIG.runes.offlineDropChance) { addRune(state, stage); count++; }
  return count;
}
export function setRuneLocked(state: GameState, id: RuneId, locked: boolean) {
  const rune = state.runes.find(value => value.id === id); if (!rune) return false;
  if (locked && !rune.locked && state.runes.filter(value => value.locked).length >= CONFIG.runes.lockMax) return false;
  rune.locked = locked; state.economyRevision++; return true;
}
export function equipRune(state: GameState, heroId: string, id: RuneId) {
  const hero = state.roster.find(value => value.id === heroId), rune = state.runes.find(value => value.id === id);
  if (!hero || !rune || state.highestCleared < CONFIG.runes.unlockStage) return false;
  for (const owner of state.roster) if (runeSlots(owner)[rune.slot - 1] === id) { owner.runes ??= emptyRunes(); owner.runes[rune.slot - 1] = null; }
  hero.runes ??= emptyRunes(); hero.runes[rune.slot - 1] = id; state.economyRevision++; return true;
}
export function unequipRune(state: GameState, heroId: string, slot: RuneSlot) {
  const hero = state.roster.find(value => value.id === heroId); if (!hero?.runes?.[slot - 1]) return false;
  hero.runes[slot - 1] = null; state.economyRevision++; return true;
}
export function unequipAllRunes(state: GameState, heroId: string) {
  const hero = state.roster.find(value => value.id === heroId); if (!hero) return 0;
  const count = runeSlots(hero).filter(Boolean).length; hero.runes = emptyRunes(); if (count) state.economyRevision++; return count;
}
export function activeRuneSets(state: Pick<GameState, 'runes'>, hero: OwnedHero) {
  const counts = Object.fromEntries(runeSetSchema.options.map(set => [set, 0])) as Record<RuneSet, number>;
  for (const id of runeSlots(hero)) { const rune = state.runes.find(value => value.id === id); if (rune) counts[rune.set]++; }
  return counts;
}
export function runeBonuses(state: Pick<GameState, 'runes'>, hero: OwnedHero) {
  const counts = activeRuneSets(state, hero);
  const result: Record<string, number> = {};
  for (const set of runeSetSchema.options) for (const tier of (counts[set] >= 4 ? ['two','four'] : counts[set] >= 2 ? ['two'] : []) as ('two'|'four')[])
    for (const [key, value] of Object.entries(CONFIG.runes.sets[set][tier])) result[key] = (result[key] ?? 0) + value;
  return result;
}
export function useBestRunes(state: GameState, heroId: string) {
  const hero = state.roster.find(value => value.id === heroId); if (!hero || state.highestCleared < CONFIG.runes.unlockStage) return null;
  const before = displayPower(state, hero), prior = [...runeSlots(hero)]; hero.runes ??= emptyRunes();
  const candidates = slots.map(slot => state.runes.filter(rune => rune.slot === slot && (!wornBy(state, rune.id) || wornBy(state, rune.id)?.id === heroId))
    .sort((a,b) => runeScore(b) - runeScore(a) || a.id.localeCompare(b.id)).slice(0, 12));
  // Start from current loadout, then hill climb one slot at a time. Power includes completed sets.
  for (let pass = 0; pass < 3; pass++) for (const [index, entries] of candidates.entries()) {
    let best = hero.runes[index], score = displayPower(state, hero);
    for (const candidate of entries) { hero.runes[index] = candidate.id; const next = displayPower(state, hero); if (next > score || (next === score && candidate.id < (best ?? 'z'))) { best = candidate.id; score = next; } }
    hero.runes[index] = best ?? null;
  }
  // A two-piece set can be invisible to single-slot hill climbing. Try paired replacements.
  let bestPair: [number, RuneId, number, RuneId] | null = null, pairPower = displayPower(state, hero);
  for (let left = 0; left < 6; left++) for (let right = left + 1; right < 6; right++) {
    const oldLeft = hero.runes[left]!, oldRight = hero.runes[right]!;
    for (const first of candidates[left]!.slice(0, 5)) for (const second of candidates[right]!.slice(0, 5)) {
      if (first.set !== second.set) continue;
      hero.runes[left] = first.id; hero.runes[right] = second.id;
      const value = displayPower(state, hero);
      if (value > pairPower) { pairPower = value; bestPair = [left, first.id, right, second.id]; }
    }
    hero.runes[left] = oldLeft; hero.runes[right] = oldRight;
  }
  if (bestPair) { hero.runes[bestPair[0]] = bestPair[1]; hero.runes[bestPair[2]] = bestPair[3]; }
  const changed = prior.filter((id, index) => id !== hero.runes![index]).length, powerDelta = displayPower(state, hero) - before;
  if (changed) state.economyRevision++;
  emit(state, { type: 'useBestRunes', heroId, changed, powerDelta }); return { changed, powerDelta };
}
export function runeEnhanceCost(rune: Rune) { return Math.round(CONFIG.runes.upgrade.costBase * CONFIG.enemies.scalingPerStage ** (rune.dropStage - 1) * CONFIG.runes.rarityMult[rune.rarity] * (rune.level + 1) ** CONFIG.runes.upgrade.costExp); }
export function runeEnhanceRate(next: number) { return CONFIG.runes.upgrade.successRate[next] ?? 0; }
export function expectedRuneEnhanceCost(rune: Rune, target: number) { let total = 0; for (let level = rune.level; level < target; level++) total += runeEnhanceCost({ ...rune, level }) / runeEnhanceRate(level + 1); return Math.round(total); }
export function enhanceRune(state: GameState, id: RuneId) {
  const rune = state.runes.find(value => value.id === id); if (!rune || rune.level >= CONFIG.runes.upgrade.maxLevel) return null;
  const cost = runeEnhanceCost(rune); if (state.gold < cost) return null;
  const from = rune.level, success = draw(state, true) < runeEnhanceRate(from + 1);
  goldChange(state, -cost, 'rune enhance'); rune.spent += cost;
  if (success) {
    rune.level++;
    if (CONFIG.runes.milestones.includes(rune.level)) {
      if (rune.subs.length < 4) { const sub = newSub(state, rune, true); if (sub) rune.subs.push(sub); }
      else { const sub = choose(state, rune.subs, true), roll = CONFIG.runes.subRoll[sub.stat]; if (roll) { sub.value = round(sub.value + range(state, roll, true)); sub.rolls++; } }
    }
    dailyProgress(state, 'upgrades');
  }
  emit(state, { type: 'runeEnhance', runeId: id, from, to: rune.level, cost, success }); state.economyRevision++;
  return { from, to: rune.level, cost, success };
}
export function autoEnhanceRune(state: GameState, id: RuneId, target: number) {
  const rune = state.runes.find(value => value.id === id); if (!rune || !ENHANCE_TARGETS.includes(target as typeof ENHANCE_TARGETS[number]) || target <= rune.level) return null;
  const from = rune.level;
  const { attempts, successes, failures, goldSpent, stop } = runAutoEnhance({ target, maxLevel: CONFIG.runes.upgrade.maxLevel, level: () => rune.level, nextCost: () => runeEnhanceCost(rune), gold: () => state.gold, attempt: () => enhanceRune(state,id) });
  emit(state, { type: 'runeAutoEnhance', runeId: id, target, from, to: rune.level, attempts, successes, failures, goldSpent, stop });
  return { from, to: rune.level, attempts, successes, failures, goldSpent, stop };
}
