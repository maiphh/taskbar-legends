import { CONFIG, stageConfig } from '../../src/config';
import { autoEnhance, chest, enhance, farmChestRoll, grantXp, pull, upgradeCost } from '../../src/core/economy';
import { clearRuneDrop, autoEnhanceRune, enhanceRune, runeEnhanceCost } from '../../src/core/runes';
import { applyOffline, expectedFarmRewards } from '../../src/core/save';
import { applyEvolve, applyFeed, evolveCost, evolveReason, feedReason } from '../../src/core/hero-progression';
import { altarReason, altarShelf, applyAltarAction, releasePayout, type AltarAction } from '../../src/core/shard-altar';
import { claimQuest, utcDay } from '../../src/core/quests';
import { applySkillRank, skillRankReason } from '../../src/core/skill-tomes';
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
      for (let i = 0; i < clears; i++) {
        if (first && i === 0) chest(state, stage); else farmChestRoll(state, stage);
        clearRuneDrop(state, stage, first && i === 0);
        // Same per-clear Basic Ration chance as a live stage clear, rolled from server time so a client cannot pick the outcome.
        const roll = (Math.imul(state.seed ^ stage, 0x9e3779b1) ^ Math.imul((Math.floor(context.now / 1000) + i) >>> 0, 0x85ebca6b)) >>> 0;
        if (roll / 0x100000000 < CONFIG.heroProgression.stageBasicChance) state.materials.rations.basic++;
      }
      return { stage, clears, first, gold: reward.gold * clears, xp: reward.xp * clears };
    }
    case 'evolve_hero': {
      const action = { type: 'evolveHero' as const, heroId: command.hero_id, rank: command.rank };
      const reason = evolveReason(state, action);
      if (reason) {
        const hero = state.roster.find(h => h.id === command.hero_id);
        const cost = hero ? evolveCost(hero.evolve + 1) : undefined;
        throw new CommandError(hero && cost && command.rank === hero.evolve + 1 && (state.gold < cost.gold || hero.stones < 1) ? 'insufficient_funds' : 'invalid_command', reason);
      }
      const gold = evolveCost(command.rank)!.gold;
      if (!applyEvolve(state, action)) throw new CommandError('invalid_command', 'Evolve unavailable');
      const hero = state.roster.find(h => h.id === command.hero_id)!;
      return { hero_id: hero.id, rank: hero.evolve, gold, stones_left: hero.stones };
    }
    case 'feed_rations': {
      const action = { type: 'feedRations' as const, heroId: command.hero_id, mode: command.mode, ...(command.size ? { size: command.size } : {}) };
      const reason = feedReason(state, action);
      if (reason) throw new CommandError(reason === 'Need Rations.' ? 'insufficient_funds' : 'invalid_command', reason);
      const before = { ...state.materials.rations };
      if (!applyFeed(state, action)) throw new CommandError('invalid_command', 'Level Up unavailable');
      const hero = state.roster.find(h => h.id === command.hero_id)!;
      const spent = { basic: before.basic - state.materials.rations.basic, fine: before.fine - state.materials.rations.fine, rich: before.rich - state.materials.rations.rich };
      return { hero_id: hero.id, level: hero.level, xp: hero.xp, spent };
    }
    case 'skill_rank': {
      const action = { type: 'rankSkill' as const, heroId: command.hero_id, rank: command.rank };
      const reason = skillRankReason(state, action);
      if (reason) throw new CommandError(/^Need /.test(reason) ? 'insufficient_funds' : 'invalid_command', reason);
      if (!applySkillRank(state, action)) throw new CommandError('invalid_command', 'Skill rank unavailable');
      return { hero_id: command.hero_id, rank: command.rank };
    }
    case 'claim_quest': {
      const before = { gold: state.gold, tickets: state.tickets, elite: state.eliteTickets, shards: state.shards, basic: state.materials.rations.basic };
      if (!claimQuest(state, command.id, command.day)) throw new CommandError('invalid_command', 'Quest is not ready to claim.');
      return {
        id: command.id,
        gold: state.gold - before.gold,
        tickets: state.tickets - before.tickets,
        elite: state.eliteTickets - before.elite,
        shards: state.shards - before.shards,
        basic: state.materials.rations.basic - before.basic,
      };
    }
    case 'altar_buy': case 'altar_refresh': case 'hero_release': {
      const action: AltarAction = command.type === 'altar_buy' ? { type: 'buyAltar', day: command.day, refresh: command.refresh, offer: command.offer }
        : command.type === 'altar_refresh' ? { type: 'refreshAltar', day: command.day, refresh: command.refresh } : { type: 'releaseHero', heroId: command.hero_id };
      // The shelf day is a UTC day number; accept the client's day only within one day of server time.
      if (action.type !== 'releaseHero' && Math.abs(action.day - utcDay(context.now)) > 1) throw new CommandError('invalid_command', 'Shop day is out of range');
      const reason = altarReason(state, state.party.map(unit => unit.sourceId), altarShelf(state, action.type === 'releaseHero' ? 0 : action.day), action);
      if (reason) throw new CommandError(/^Need /.test(reason) ? 'insufficient_funds' : 'invalid_command', reason);
      const payout = action.type === 'releaseHero' ? releasePayout(action.heroId) : undefined;
      if (!applyAltarAction(state, action)) throw new CommandError('invalid_command', 'Shard Altar action unavailable');
      if (action.type === 'buyAltar') return { offer: action.offer };
      if (action.type === 'refreshAltar') return { refresh: state.altar?.refresh ?? 0 };
      return { hero_id: action.heroId, shards: payout!.shards, tomes: payout!.tomes };
    }
  }
}
