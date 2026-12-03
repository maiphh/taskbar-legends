import { CONFIG, stageConfig } from '../../src/config';
import { autoEnhance, chest, enhance, farmChestRoll, grantXp, pull, upgradeCost } from '../../src/core/economy';
import { clearRuneDrop, autoEnhanceRune, enhanceRune, runeEnhanceCost } from '../../src/core/runes';
import { applyOffline, expectedFarmRewards } from '../../src/core/save';
import type { GameState } from '../../src/core/model';
import type { Command } from '../../src/online/protocol';
import { clampFarmProofs } from '../../src/online/state';
import { ONLINE } from './config';

export class CommandError extends Error { constructor(public code: 'insufficient_funds'|'invalid_command'|'invalid_claim'|'rate_limited'|'offline_required', message: string) { super(message); } }
export interface CommandContext { now: number; lastServerMs: number; lastStageMs: number; recentPulls: number; recentEnhances: number; }
export function runCommand(state: GameState, command: Command, context: CommandContext): unknown {
  switch (command.type) {
    case 'pull': {
      if (context.recentPulls++ >= ONLINE.maxPullsPerWindow) throw new CommandError('rate_limited', 'Pull rate limit reached');
      if ((command.ticket === 'elite' ? state.eliteTickets : state.tickets) < CONFIG.gacha.costTickets) throw new CommandError('insufficient_funds', 'Not enough tickets');
      const before = state.eventSeq; pull(state, command.ticket);
      return { event: state.events.find(event => event.data.type === 'pull' && event.seq > before)?.data ?? null };
    }
    case 'gear_enhance': {
      if (context.recentEnhances >= ONLINE.maxEnhancesPerWindow) throw new CommandError('rate_limited', 'Enhancement rate limit reached');
      const gear = state.inventory.find(item => item.id === command.gear_id);
      if (!gear || gear.level >= CONFIG.gear.upgrade.maxLevel || (command.target !== undefined && command.target <= gear.level)) throw new CommandError('invalid_command', 'Gear enhancement unavailable');
      if (state.gold < upgradeCost(gear)) throw new CommandError('insufficient_funds', 'Not enough gold');
      const result = command.target ? autoEnhance(state, command.gear_id, command.target, ONLINE.maxEnhancesPerWindow - context.recentEnhances) : enhance(state, command.gear_id);
      if (!result) throw new CommandError(state.gold === 0 ? 'insufficient_funds' : 'invalid_command', 'Enhancement unavailable');
      context.recentEnhances += 'attempts' in result ? result.attempts : 1;
      return result;
    }
    case 'rune_enhance': {
      if (context.recentEnhances >= ONLINE.maxEnhancesPerWindow) throw new CommandError('rate_limited', 'Enhancement rate limit reached');
      const rune = state.runes.find(item => item.id === command.rune_id);
      if (!rune || rune.level >= CONFIG.runes.upgrade.maxLevel || (command.target !== undefined && command.target <= rune.level)) throw new CommandError('invalid_command', 'Rune enhancement unavailable');
      if (state.gold < runeEnhanceCost(rune)) throw new CommandError('insufficient_funds', 'Not enough gold');
      const result = command.target ? autoEnhanceRune(state, command.rune_id, command.target, ONLINE.maxEnhancesPerWindow - context.recentEnhances) : enhanceRune(state, command.rune_id);
      if (!result) throw new CommandError(state.gold === 0 ? 'insufficient_funds' : 'invalid_command', 'Enhancement unavailable');
      context.recentEnhances += 'attempts' in result ? result.attempts : 1;
      return result;
    }
    case 'offline_claim': {
      const elapsed = Math.max(0, context.now - context.lastServerMs);
      if (elapsed < 1000) throw new CommandError('offline_required', 'No offline time accrued');
      clampFarmProofs(state);
      return applyOffline(state, elapsed);
    }
    case 'stage_claim': {
      const { stage, clears, gold, xp } = command;
      if (stage > CONFIG.stages.length || stage > state.highestCleared + 1 || (stage === state.highestCleared + 1 && clears !== 1)) throw new CommandError('invalid_claim', 'Stage unlock order or clear count invalid');
      const minSeconds = ONLINE.minStageSeconds(stage) * clears;
      if (context.now - context.lastStageMs < minSeconds * 1000) throw new CommandError('invalid_claim', 'Stage cleared too quickly');
      const reward = expectedFarmRewards(stage);
      if (gold > Math.ceil(reward.gold * clears * ONLINE.rewardTolerance) || xp > Math.ceil(reward.xp * clears * ONLINE.rewardTolerance)) throw new CommandError('invalid_claim', 'Claimed reward exceeds bound');
      const first = stage === state.highestCleared + 1;
      if (first) { state.highestCleared = stage; state.progress = stage === CONFIG.stages.length ? { kind: 'COMPLETE', stage } : stageConfig(stage + 1).isBoss ? { kind: 'BOSS_READY', stage, bossStage: stage + 1, failedPower: 0, bossLosses: 0 } : { kind: 'PUSHING', stage: stage + 1 }; }
      state.gold += reward.gold * clears;
      grantXp(state, reward.xp * clears, state.partyIds);
      state.stats.clears += clears;
      state.stats.goldEarned += reward.gold * clears;
      for (let i = 0; i < clears; i++) { if (first && i === 0) chest(state, stage); else farmChestRoll(state, stage); clearRuneDrop(state, stage, first && i === 0); }
      return { stage, clears, first, gold: reward.gold * clears, xp: reward.xp * clears };
    }
  }
}
