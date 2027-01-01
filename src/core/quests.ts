import { z } from 'zod';
import { CONFIG } from '../config';
import { goldChange } from './events';
import type { GameState } from './model';

/** First-ten-minutes walkthrough: fight, team, summon, equip, collect, Level Up, Evolve. */
export const guideSteps = ['battle', 'formation', 'summon', 'equip', 'journal', 'claim', 'levelUp', 'evolve'] as const;
export type GuideStep = typeof guideSteps[number];
export type Reward = Partial<Record<'gold' | 'normal' | 'elite' | 'shards' | 'basic', number>>;
const rules = CONFIG.quests;
type Daily = keyof typeof rules.daily;
type Milestone = keyof typeof rules.milestones;
export const questGroupSchema = z.enum(['Newbie', 'Daily', 'Milestones']);
export type QuestGroup = z.infer<typeof questGroupSchema>;
export interface QuestRow {
  id: string; title: string; group: QuestGroup; value: number; target: number; reward: Reward;
  status: 'Claimed' | 'Claim' | 'Skipped' | 'In progress';
}
const natural = z.number().int().nonnegative();
const dailyKeys = ['clears', 'halls', 'upgrades', 'summons'] as const;
const milestoneKeys = ['chapter', 'campaign', 'evolve2', 'evolve6', 'floor', 'pulls'] as const;
const questTitles = {
  battle: 'Clear your first battle', formation: 'Set your formation', summon: 'Summon a hero', equip: 'Equip a piece of gear',
  journal: 'Open the quest journal', claim: 'Claim a quest reward', levelUp: 'Level Up a hero with Rations',
  evolve: 'Check a hero\'s Evolve track', graduate: 'Complete the walkthrough',
  clears: 'Clear campaign stages', halls: 'Clear a Reliquary Hall', upgrades: 'Upgrade gear', summons: 'Summon a hero',
  chapter: 'Clear chapter one', campaign: 'Complete the campaign', evolve2: 'Reach E2', evolve6: 'Reach E6',
  floor: 'Climb either hall', pulls: 'Recruit from either pool',
};
export function newQuestState(migrated = false) {
  return { step: migrated ? guideSteps.length : 0, skipped: migrated ? [...guideSteps] : [] as GuideStep[],
    claimed: [] as string[], day: 0, daily: { clears: 0, halls: 0, upgrades: 0, summons: 0 }, bestEvolve: 0 };
}
export const questStateSchema = z.object({
  step: natural.max(guideSteps.length),
  // 1.17 walkthrough dropped the gear 'upgrade' step; older saves keep their other skips.
  skipped: z.preprocess(value => Array.isArray(value) ? value.filter(id => (guideSteps as readonly unknown[]).includes(id)) : value, z.array(z.enum(guideSteps))),
  claimed: z.array(z.string()),
  day: natural, daily: z.record(z.enum(dailyKeys), natural), bestEvolve: natural,
}).strict().default(() => newQuestState(true));

/** Pre-1.17 walkthrough order. Index 7 meant finished. */
const oldGuideSteps = ['battle', 'formation', 'summon', 'equip', 'upgrade', 'journal', 'claim'] as const;
/**
 * Move a pre-1.17 quest state onto the 1.17 walkthrough. A finished old guide stays finished: the two new
 * steps (Level Up, Evolve) count as skipped, so graduation stays claimable. A guide in progress resumes at
 * the same lesson, or the next one when its step (gear upgrade) was removed.
 */
export function migrateGuide(quests: Record<string, unknown>): Record<string, unknown> {
  const oldStep = Math.max(0, Math.min(oldGuideSteps.length, Math.floor(Number(quests.step) || 0)));
  const skipped = Array.isArray(quests.skipped) ? quests.skipped.filter((id): id is GuideStep => (guideSteps as readonly unknown[]).includes(id)) : [];
  if (oldStep >= oldGuideSteps.length) return { ...quests, step: guideSteps.length, skipped: [...new Set([...skipped, 'levelUp', 'evolve'])] };
  const next = oldGuideSteps.slice(oldStep).find(id => id !== 'upgrade') as GuideStep;
  return { ...quests, step: guideSteps.indexOf(next), skipped };
}

export const utcDay = (milliseconds: number) => Math.floor(milliseconds / 86_400_000);
export function setQuestDay(state: GameState, day: number) {
  if (day <= state.quests.day) return;
  state.quests.day = day;
  state.quests.daily = { clears: 0, halls: 0, upgrades: 0, summons: 0 };
  state.quests.claimed = state.quests.claimed.filter(id => !dailyKeys.some(key => key === id));
}
export function advanceGuide(state: GameState, action: GuideStep) {
  if (guideSteps[state.quests.step] === action) state.quests.step++;
}
export function skipGuide(state: GameState, expected: number, all: boolean) {
  const quest = state.quests;
  if (expected !== quest.step) return;
  const skipped = guideSteps.slice(expected, all ? undefined : expected + 1);
  quest.skipped.push(...skipped);
  quest.step += skipped.length;
}
export function dailyProgress(state: GameState, task: Daily) {
  state.quests.daily[task] = Math.min(rules.daily[task].target, state.quests.daily[task] + 1);
}
export function questRows(state: GameState): QuestRow[] {
  const q = state.quests;
  const progress: Record<Milestone, number> = {
    chapter: state.highestCleared, campaign: state.highestCleared, pulls: state.stats.pulls,
    floor: Math.max(state.halls.best.embers.length, state.halls.best.hexes.length),
    evolve2: Math.max(q.bestEvolve, ...state.roster.map(hero => hero.evolve)),
    evolve6: Math.max(q.bestEvolve, ...state.roster.map(hero => hero.evolve)),
  };
  function row(group: QuestGroup, id: keyof typeof questTitles, value: number, target: number, reward: Reward, skipped = false): QuestRow {
    const status = q.claimed.includes(id) ? 'Claimed' : skipped ? 'Skipped' : value >= target ? 'Claim' : 'In progress';
    return { group, id, title: questTitles[id], value: Math.min(target, value), target, reward, status };
  }
  return [
    row('Newbie', 'graduate', q.step, guideSteps.length, rules.newbie.graduate),
    ...guideSteps.map((id, i) => row('Newbie', id, Number(q.step > i && !q.skipped.includes(id)), 1, rules.newbie[id], q.skipped.includes(id))),
    ...dailyKeys.map(id => row('Daily', id, q.daily[id], rules.daily[id].target, rules.daily[id].reward)),
    ...milestoneKeys.map(id => row('Milestones', id, progress[id], rules.milestones[id].target, rules.milestones[id].reward)),
  ];
}
const statusOrder: Record<QuestRow['status'], number> = { Claim: 0, 'In progress': 1, Claimed: 2, Skipped: 3 };
export function sortQuestRows(rows: readonly QuestRow[]): QuestRow[] {
  return [...rows].sort((a, b) => statusOrder[a.status] - statusOrder[b.status]);
}
export function claimQuest(state: GameState, id: string, day: number): boolean {
  const row = questRows(state).find(row => row.id === id);
  if (row?.status !== 'Claim' || (row.group === 'Daily' && day !== state.quests.day)) return false;
  state.quests.claimed.push(id);
  const reward = row.reward;
  goldChange(state, reward.gold ?? 0, 'quest');
  state.tickets += reward.normal ?? 0;
  state.eliteTickets += reward.elite ?? 0;
  state.shards += reward.shards ?? 0;
  state.materials.rations.basic += reward.basic ?? 0;
  state.economyRevision++;
  advanceGuide(state, 'claim');
  return true;
}
export function claimAllQuests(state: GameState, group: QuestGroup, day: number): number {
  let claimed = 0;
  for (;;) {
    const ready = questRows(state).filter(row => row.group === group && row.status === 'Claim');
    let pass = 0;
    for (const row of ready) {
      if (claimQuest(state, row.id, day)) {
        claimed++;
        pass++;
      }
    }
    if (pass === 0) break;
  }
  return claimed;
}
