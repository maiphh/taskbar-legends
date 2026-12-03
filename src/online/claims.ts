import { expectedFarmRewards } from '../core/save';
import type { GameState } from '../core/model';
import type { Command } from './protocol';

export interface ClaimCursor { highestCleared: number; statsClears: number }

export function campaignStage(state: GameState): number {
  const progress = state.progress.kind === 'HALL' ? state.progress.campaign : state.progress;
  if (progress.kind === 'BOSS_READY') return progress.stage;
  return progress.stage || state.highestCleared || 1;
}

/** Stage claims for campaign clears since the cursor. Hall clears stay client-side; the server has no hall command. */
export function stageClaimsSince(state: GameState, cursor: ClaimCursor): { commands: Command[]; cursor: ClaimCursor } {
  const next = { ...cursor };
  const commands: Command[] = [];
  const firsts = Math.max(0, state.highestCleared - cursor.highestCleared);
  const clearDelta = Math.max(0, state.stats.clears - cursor.statsClears);
  for (let stage = cursor.highestCleared + 1; stage <= state.highestCleared; stage += 1) {
    const reward = expectedFarmRewards(stage);
    commands.push({ type: 'stage_claim', stage, clears: 1, gold: reward.gold, xp: reward.xp });
  }
  next.highestCleared = state.highestCleared;
  const farm = Math.max(0, clearDelta - firsts);
  if (farm > 0 && state.progress.kind !== 'HALL' && state.highestCleared > 0) {
    const stage = Math.min(campaignStage(state), state.highestCleared);
    let left = farm;
    while (left > 0 && stage > 0) {
      const clears = Math.min(100, left);
      const reward = expectedFarmRewards(stage);
      commands.push({ type: 'stage_claim', stage, clears, gold: reward.gold * clears, xp: reward.xp * clears });
      left -= clears;
    }
  }
  next.statsClears = state.stats.clears;
  return { commands, cursor: next };
}
