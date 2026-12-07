import { CONFIG, stageConfig, type EnemyKind } from '../config';
import type { GameState, HallId, Progress } from './model';
import { random } from './rng';

export const hallIds = ['embers', 'hexes'] as const;
export const rationSizes = ['basic', 'fine', 'rich'] as const;
type HallProgress = Extract<Progress, { kind: 'HALL' }>;
type HallAccount = Pick<GameState, 'highestCleared' | 'halls'>;

export function unlockedFloors(state: HallAccount, hall: HallId): number {
  return state.highestCleared < CONFIG.halls[hall].unlockStage ? 0 : Math.min(CONFIG.halls.gold.length, state.halls.best[hall].length + 1);
}

export function defaultHall(state: HallAccount) {
  // Prefer the newly opened Hexes on an equal floor.
  const hall = state.halls.best.embers.length > state.halls.best.hexes.length ? 'embers' : 'hexes';
  return { hall, floor: Math.max(1, state.halls.best[hall].length) } as const;
}

export function hallStage(hall: HallId, floor: number) {
  return CONFIG.halls[hall].stageOffset + floor;
}
export function hallLabel(hall: HallId, floor: number) {
  return `${hall === 'embers' ? 'Embers' : 'Hexes'} F${floor}`;
}
export function hallEnemies(hall: HallId): EnemyKind[] {
  const rules = CONFIG.halls[hall];
  const wave = stageConfig(rules.unlockStage).waves[0]!;
  if (!('boss' in wave)) throw new Error('Hall requires a campaign boss');
  return [wave.boss, ...rules.adds];
}
export function activeHall(progress: Progress): HallProgress | undefined {
  return progress.kind === 'HALL' && progress.activeFloor > 0 ? progress : undefined;
}
export function hallDrops(hall: HallId, floor: number) {
  return hall === 'embers'
    ? { rations: CONFIG.halls.rationChances[floor - 1]!, tomes: 0 }
    : { rations: [], tomes: CONFIG.halls.tomeChances[floor - 1]! };
}

/** A hall material and ticket each use a draw from the saved, independent loot stream. */
export function rollHallLoot(state: GameState, hall: HallId, floor: number): boolean {
  const stream = { rng: state.halls.rng ?? ((state.seed ^ 0x48414c4c) >>> 0) };
  const odds = hallDrops(hall, floor);
  let roll = random(stream);
  if (hall === 'hexes') {
    if (roll < odds.tomes) state.materials.tomes++;
  } else {
    for (const [index, size] of rationSizes.entries()) {
      roll -= odds.rations[index] ?? 0;
      if (roll < 0) { state.materials.rations[size]++; break; }
    }
  }
  const ticket = random(stream) < CONFIG.rewards.farmTicketChance;
  state.halls.rng = stream.rng;
  return ticket;
}
