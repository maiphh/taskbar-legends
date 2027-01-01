import { activeHall, hallLabel } from './halls';
import { CONFIG, isBossEnemyId, slotSchema, stageConfig, ticksForSeconds } from '../config';
import { cheapestEquippedUpgrade, gearScore, getOwned, heroStats, upgradeCost } from './economy';
import { getPartyEnemyDefinition, partyWaveKinds } from './party-enemies';
import { partyKillReward, stageClearReward } from './rewards';
import type { GameEvent, GameState, Gear, ItemId, Progress, Unit } from './model';

export interface CampaignPresentation { lane: string; management: string; tone: 'normal' | 'farm' | 'boss' | 'complete'; action: 'Push now' | 'Fight boss' | 'Retry boss' | null }
/** Short, persistent, read-only explanation of the current campaign gate. */
export function campaignPresentation(progress: Progress, paused: boolean): CampaignPresentation {
  let result: CampaignPresentation;
  switch (progress.kind) {
    case 'HALL': {
      const name = hallLabel(progress.hall, progress.floor), ready = progress.activeFloor !== progress.floor;
      const farm = progress.activeFloor ? hallLabel(progress.hall, progress.activeFloor) : stageConfig(progress.stage).id;
      result = { lane: name, management: ready ? `${name} retry ready · farming ${farm}` : `Farming ${name}`,
        tone: 'farm', action: ready ? 'Retry boss' : null };
      break;
    }
    case 'PUSHING': result = { lane: `Stage ${stageConfig(progress.stage).id} · Pushing`, management: `Stage ${stageConfig(progress.stage).id} · Pushing`, tone: 'normal', action: null }; break;
    case 'FARMING': result = { lane: `Farming ${stageConfig(progress.stage).id}`, management: `Farming ${stageConfig(progress.stage).id} · auto retries toward ${stageConfig(progress.failedStage).id}`, tone: 'farm', action: 'Push now' }; break;
    case 'BOSS_READY': {
      const boss = stageConfig(progress.bossStage).id, farm = stageConfig(progress.stage).id;
      result = { lane: `Boss ${boss} ready`, management: `Boss ${boss} ready · farming ${farm} until start${progress.bossLosses ? ` · ${progress.bossLosses} failed` : ''}`, tone: 'boss', action: progress.bossLosses ? 'Retry boss' : 'Fight boss' }; break;
    }
    case 'BOSS_FIGHT': {
      const stage = stageConfig(progress.stage);
      const wave = stage.waves.find(entry => 'boss' in entry);
      const bossId = wave && 'boss' in wave ? wave.boss : null;
      const bossName = bossId && isBossEnemyId(bossId) ? CONFIG.enemies[bossId].name : `Boss ${stage.id}`;
      result = { lane: `${bossName}`, management: `${bossName} · Fighting`, tone: 'boss', action: null }; break;
    }
    case 'COMPLETE': result = { lane: 'Campaign complete', management: 'Campaign complete · farming the final stage continues.', tone: 'complete', action: null }; break;
  }
  return paused ? { ...result, lane: `Paused · ${result.lane}`, management: `Paused · ${result.management}` } : result;
}

/** Pure read-only views over GameState used by the HUD for feedback; never mutate state. */
export interface Affordability { heroes: boolean; gear: boolean; recruit: boolean; boss: boolean }
const upgradable = (state: GameState, item: Gear): boolean => item.level < CONFIG.gear.upgrade.maxLevel && state.gold >= upgradeCost(item);

/** Unequipped gear that beats what a party hero wears in that slot. */
export function betterUnequippedGear(state: GameState): Gear | undefined {
  const equipped = new Set(state.roster.flatMap(hero => Object.values(hero.equipment)));
  for (const id of state.partyIds) {
    const hero = getOwned(state, id);
    for (const slot of slotSchema.options) {
      const current = state.inventory.find(item => item.id === hero.equipment[slot]);
      const better = state.inventory.find(item => item.slot === slot && !equipped.has(item.id) && gearScore(item) > (current ? gearScore(current) : 0));
      if (better) return better;
    }
  }
  return undefined;
}
export function affordability(state: GameState): Affordability {
  const heroUpgrade = cheapestEquippedUpgrade(state);
  return {
    heroes: heroUpgrade !== undefined && upgradable(state, heroUpgrade),
    gear: !!state.pendingChoice?.length || state.inventory.some(item => upgradable(state, item)) || betterUnequippedGear(state) !== undefined,
    recruit: state.tickets >= CONFIG.gacha.costTickets,
    boss: state.progress.kind === 'BOSS_READY',
  };
}

export interface PopupSegment { text: string; kind: 'stat' | 'dps' }
/** `segments` carry the two-colour split (stat green, DPS blue); `label` is the same text joined by two spaces. */
export interface StatDelta { heroId: string | null; atk: number; maxHp: number; def: number; dpsPct: number; label: string; segments: PopupSegment[] }
/** Stat change from one gear upgrade (level - 1 -> level) on whoever wears it now. */
export function upgradeDelta(state: GameState, gearId: ItemId, level: number): StatDelta {
  const item = state.inventory.find(gear => gear.id === gearId);
  const owner = item ? state.roster.find(hero => hero.equipment[item.slot] === gearId) : undefined;
  const levelOnly = [{ text: `+1 LV (now +${level})`, kind: 'stat' as const }];
  if (!item || !owner) return { heroId: null, atk: 0, maxHp: 0, def: 0, dpsPct: 0, label: levelOnly[0]?.text ?? '', segments: levelOnly };
  const at = (lv: number) => heroStats({ ...state, inventory: state.inventory.map(gear => gear.id === gearId ? { ...gear, level: lv } : gear) }, owner);
  const before = at(level - 1), after = at(level);
  const dps = (stats: typeof after) => stats.atk * (1 + stats.critChance * (stats.critDamage - 1)) * stats.spd;
  const delta = { atk: after.atk - before.atk, maxHp: after.maxHp - before.maxHp, def: after.def - before.def,
    dpsPct: Math.round((dps(after) / dps(before) - 1) * 1000) / 10 };
  const parts: PopupSegment[] = [delta.atk && `+${delta.atk} ATK`, delta.maxHp && `+${delta.maxHp} HP`, delta.def && `+${delta.def} DEF`]
    .filter((part): part is string => typeof part === 'string').map(text => ({ text, kind: 'stat' }));
  if (delta.dpsPct >= 0.1) parts.push({ text: `+${delta.dpsPct}% DPS`, kind: 'dps' });
  const segments = parts.length ? parts.slice(0, 2) : levelOnly;
  return { heroId: owner.id, ...delta, label: segments.map(part => part.text).join('  '), segments };
}

export interface UpgradePopup { seq: number; age: number; gearId: ItemId; delta: StatDelta }
export function upgradePopups(state: GameState): UpgradePopup[] {
  const life = ticksForSeconds(CONFIG.view.upgradePopupSeconds);
  return state.events.filter(event => event.data.type === 'upgrade' && state.tick - event.tick < life).map(event => {
    if (event.data.type !== 'upgrade') throw new Error('unreachable');
    return { seq: event.seq, age: (state.tick - event.tick) / life, gearId: event.data.gearId, delta: upgradeDelta(state, event.data.gearId, event.data.level) };
  });
}

export type StageCue = { kind: 'clear'; stage: number; age: number } | { kind: 'boss'; stage: number; clearedStage: number | null; age: number };
function latest(state: GameState, match: (event: GameEvent) => boolean): GameEvent | undefined {
  for (let index = state.events.length - 1; index >= 0; index -= 1) { const event = state.events[index]; if (event && match(event)) return event; }
  return undefined;
}
/** First clears get a banner; entering BOSS_READY (after a clear or a lost boss) gets a "boss ready" banner. */
export function stageCue(state: GameState): StageCue | null {
  if (state.progress.kind === 'HALL') return null;
  const life = ticksForSeconds(CONFIG.view.stageCueSeconds);
  const clear = latest(state, event => event.data.type === 'clear' && !event.data.hall && event.data.first);
  const fresh = (event: GameEvent | undefined): event is GameEvent => event !== undefined && state.tick - event.tick < life;
  if (state.progress.kind === 'BOSS_READY') {
    const lost = latest(state, event => event.data.type === 'loss' && event.data.boss);
    const trigger = [clear, lost].filter(fresh).sort((a, b) => b.seq - a.seq)[0];
    if (trigger) return { kind: 'boss', stage: state.progress.bossStage, clearedStage: trigger.data.type === 'clear' ? trigger.data.stage : null, age: (state.tick - trigger.tick) / life };
  }
  if (fresh(clear) && clear.data.type === 'clear') return { kind: 'clear', stage: clear.data.stage, age: (state.tick - clear.tick) / life };
  return null;
}

/** Top-of-lane boss HP plate. Pure read of the living boss unit. */
export interface BossHpBarState {
  unitId: string;
  name: string;
  hp: number;
  maxHp: number;
  ratio: number;
  enraged: boolean;
  telegraph: string | null;
}
export function bossHpBar(state: GameState): BossHpBarState | null {
  const boss = state.enemies.find(unit => unit.boss && unit.hp > 0 && isBossEnemyId(unit.sourceId));
  if (!boss) return null;
  const bar = bossHpBarFromUnit(boss), pin = activeHall(state.progress);
  if (pin) bar.name = `${CONFIG.halls[pin.hall].echo} Echo · ${hallLabel(pin.hall, pin.activeFloor)}`;
  return bar;
}
export function bossHpBarFromUnit(boss: Unit): BossHpBarState {
  const definition = getPartyEnemyDefinition(boss.sourceId);
  let telegraph: string | null = null;
  const special = boss.specialAction;
  if (special && (special.state === 'areaMark' || special.state === 'areaImpact')) {
    if (definition.enrage && special.abilityId === definition.enrage.abilityId) telegraph = definition.enrage.telegraphLabel;
    else if (definition.special && (definition.special.kind === 'bossLocal' || definition.special.kind === 'bossGlobal')) {
      telegraph = definition.special.telegraphLabel;
    }
  }
  return {
    unitId: boss.id,
    name: definition.fullName ?? `${definition.displayName ?? boss.sourceId}, the ${definition.title ?? 'Boss'}`,
    hp: boss.hp,
    maxHp: boss.maxHp,
    ratio: boss.maxHp > 0 ? boss.hp / boss.maxHp : 0,
    enraged: (boss.procCounters?.enraged ?? 0) > 0,
    telegraph,
  };
}

export interface CompactBossAction {
  label: 'Boss' | 'Retry';
  ariaLabel: string;
  tone: 'boss' | 'hall';
}
/** Compact HUD Boss / Hall Retry button state. Null when no manual start is waiting. */
export function compactBossAction(progress: Progress): CompactBossAction | null {
  if (progress.kind === 'BOSS_READY') {
    const retry = progress.bossLosses > 0;
    return {
      label: retry ? 'Retry' : 'Boss',
      ariaLabel: `${retry ? 'Retry' : 'Fight'} Boss ${stageConfig(progress.bossStage).id}`,
      tone: 'boss',
    };
  }
  if (progress.kind === 'HALL' && progress.activeFloor !== progress.floor) {
    return {
      label: 'Retry',
      ariaLabel: `Retry ${hallLabel(progress.hall, progress.floor)}`,
      tone: 'hall',
    };
  }
  return null;
}

export interface StageEnemyIntel {
  id: string;
  name: string;
  count: number;
  atlasKey: string;
  roleTag: string;
  isBoss: boolean;
  isHazard: boolean;
}
export interface StageBossIntel {
  name: string;
  cleaveEvery: number;
  cleaveLabel: string;
  enrageHpPct: number;
  enrageAtkMult: number;
  timeoutSec: number;
}
export interface StageIntel {
  stageNumber: number;
  id: string;
  chapter: number;
  waveCount: number;
  isBoss: boolean;
  timeoutSec: number | null;
  firstClearTickets: number;
  firstClearChest: boolean;
  rewards: { gold: number; xp: number };
  enemies: StageEnemyIntel[];
  boss: StageBossIntel | null;
  unlocks: string[];
}

const ENEMY_NAMES: Record<string, string> = {
  grunt: 'Goblin',
  archer: 'Skeleton',
  brute: 'Mushroom',
  assassin: 'Assassin',
  bomber: 'Bomber',
};
const ENEMY_ROLES: Record<string, string> = {
  grunt: 'Melee',
  archer: 'Ranged',
  brute: 'Heavy melee',
  assassin: 'Targets rear',
  bomber: 'AoE blast',
};

/** Pure read-only stage intel matching live wave composition, kill/clear rewards, boss kit, and config unlocks. */
export function stageIntel(stageNumber: number): StageIntel {
  const stage = stageConfig(stageNumber);
  const clear = stageClearReward(stageNumber);
  let gold = clear.gold;
  let xp = clear.xp;
  const counts = new Map<string, number>();
  const order: string[] = [];
  let bossId: string | null = null;

  for (const [waveIndex, wave] of stage.waves.entries()) {
    const original = 'enemies' in wave ? wave.enemies : [wave.boss, ...wave.adds];
    for (const sourceId of partyWaveKinds(stage.index, waveIndex + 1, original, stage.isBoss)) {
      const reward = partyKillReward(sourceId, stageNumber);
      gold += reward.gold;
      xp += reward.xp;
      if (!counts.has(sourceId)) order.push(sourceId);
      counts.set(sourceId, (counts.get(sourceId) ?? 0) + 1);
      if (!bossId && isBossEnemyId(sourceId)) bossId = sourceId;
    }
  }

  const orderedIds = bossId ? [bossId, ...order.filter(id => id !== bossId)] : order;
  const enemies: StageEnemyIntel[] = orderedIds.map(id => {
    const def = getPartyEnemyDefinition(id);
    const isBoss = isBossEnemyId(id);
    return {
      id,
      name: isBoss ? (def.fullName ?? def.displayName ?? id) : (ENEMY_NAMES[id] ?? def.displayName ?? id),
      count: counts.get(id) ?? 0,
      atlasKey: isBoss ? (def.heroSprite ?? CONFIG.view.enemyAssets[def.visualKind]) : CONFIG.view.enemyAssets[def.visualKind],
      roleTag: isBoss ? 'Boss' : (ENEMY_ROLES[id] ?? 'Melee'),
      isBoss,
      isHazard: isBoss || id === 'assassin' || id === 'bomber',
    };
  });

  let boss: StageBossIntel | null = null;
  if (stage.isBoss && bossId) {
    const def = getPartyEnemyDefinition(bossId);
    const special = def.special && (def.special.kind === 'bossLocal' || def.special.kind === 'bossGlobal') ? def.special : null;
    boss = {
      name: def.fullName ?? def.displayName ?? bossId,
      cleaveEvery: special?.every ?? 0,
      cleaveLabel: special?.telegraphLabel ?? '',
      enrageHpPct: def.enrage?.hpPct ?? 0,
      enrageAtkMult: def.enrage?.atkMult ?? 1,
      timeoutSec: stage.timeoutSec,
    };
  }

  const unlocks: string[] = [];
  if (stageNumber === CONFIG.runes.unlockStage) unlocks.push('Runes');
  if (stageNumber === CONFIG.halls.embers.unlockStage) unlocks.push(CONFIG.halls.embers.name);
  if (stageNumber === CONFIG.halls.hexes.unlockStage) unlocks.push(CONFIG.halls.hexes.name);

  return {
    stageNumber,
    id: stage.id,
    chapter: stage.chapter,
    waveCount: stage.waves.length,
    isBoss: stage.isBoss,
    timeoutSec: stage.isBoss ? stage.timeoutSec : null,
    firstClearTickets: stage.firstClearTickets,
    firstClearChest: Boolean(CONFIG.rewards.firstClearChest),
    rewards: { gold, xp },
    enemies,
    boss,
    unlocks,
  };
}
