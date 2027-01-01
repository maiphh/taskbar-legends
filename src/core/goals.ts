import { CONFIG, stageConfig, type GoalKind } from '../config';
import { shortHeroName } from '../hero-name';
import { evolveReason, feedReason } from './hero-progression';
import type { GameState } from './model';
import { guideSteps, questRows, type GuideStep, type QuestGroup, type QuestRow, type Reward } from './quests';

export type GoalTab = 'home' | 'heroes' | 'formation' | 'recruit' | 'stages' | 'quests';
export interface GoalJump { tab: GoalTab; heroTab?: 'items' | 'levelUp' | 'evolve'; heroId?: string; questGroup?: QuestGroup }
/** The single next thing to do, shown in the next-goal banner. Read-only. */
export interface Goal {
  kind: GoalKind; id: string; title: string; value: number; target: number; reward: Reward;
  /** Walkthrough position (1-based) while the guide is running. */
  step?: { index: number; total: number };
  jump: GoalJump;
}

const guideGoals: Record<GuideStep, { title: string; jump: GoalJump }> = {
  battle: { title: 'Clear your first battle', jump: { tab: 'home' } },
  formation: { title: 'Set your formation', jump: { tab: 'formation' } },
  summon: { title: 'Summon a hero in Recruit', jump: { tab: 'recruit' } },
  equip: { title: 'Equip a piece of gear', jump: { tab: 'heroes', heroTab: 'items' } },
  journal: { title: 'Open the quest journal', jump: { tab: 'quests', questGroup: 'Newbie' } },
  claim: { title: 'Claim a quest reward', jump: { tab: 'quests', questGroup: 'Newbie' } },
  levelUp: { title: 'Level Up a hero with Rations', jump: { tab: 'heroes', heroTab: 'levelUp' } },
  evolve: { title: 'Open Evolve: Stones raise a hero', jump: { tab: 'heroes', heroTab: 'evolve' } },
};
const hasRations = (state: GameState) => Object.values(state.materials.rations).some(count => count > 0);
/** Party first, then the rest of the roster, so goals point at heroes that fight. */
function heroOrder(state: GameState) {
  return [...state.roster].sort((a, b) => Number(!state.partyIds.includes(a.id)) - Number(!state.partyIds.includes(b.id)));
}
function claimGoal(row: QuestRow): Goal {
  return { kind: 'claim', id: `claim:${row.id}`, title: `Claim: ${row.title}`, value: row.value, target: row.target, reward: row.reward, jump: { tab: 'quests', questGroup: row.group } };
}

function guide(state: GameState, rows: QuestRow[]): Goal | null {
  const step = guideSteps[state.quests.step];
  if (!step) return null;
  const { title, jump } = guideGoals[step];
  const base = { kind: 'guide' as const, id: `guide:${step}`, value: state.quests.step, target: guideSteps.length,
    reward: CONFIG.quests.newbie[step], step: { index: state.quests.step + 1, total: guideSteps.length } };
  if (step === 'levelUp' && !hasRations(state)) {
    const rations = rows.find(row => row.status === 'Claim' && (row.reward.basic ?? 0) > 0);
    if (rations) return { ...base, title: `Claim Rations: ${rations.title}`, jump: { tab: 'quests', questGroup: rations.group } };
    return { ...base, title: 'Farm stages for Rations, then Level Up', jump: { tab: 'home' } };
  }
  return { ...base, title, jump };
}
function evolve(state: GameState): Goal | null {
  const hero = heroOrder(state).find(owned => owned.evolve < 6 && !evolveReason(state, { type: 'evolveHero', heroId: owned.id, rank: owned.evolve + 1 }));
  if (!hero) return null;
  const rank = hero.evolve + 1;
  return { kind: 'evolve', id: `evolve:${hero.id}:${rank}`, title: `Evolve ${shortHeroName(hero.id)} to E${rank}`, value: hero.stones, target: 1,
    reward: {}, jump: { tab: 'heroes', heroTab: 'evolve', heroId: hero.id } };
}
function levelUp(state: GameState): Goal | null {
  const hero = heroOrder(state).filter(owned => state.partyIds.includes(owned.id))
    .sort((a, b) => a.level - b.level).find(owned => !feedReason(state, { type: 'feedRations', heroId: owned.id, mode: 'next' }));
  if (!hero) return null;
  return { kind: 'levelUp', id: `levelUp:${hero.id}:${hero.level}`, title: `Level Up ${shortHeroName(hero.id)} to Lv ${hero.level + 1}`,
    value: hero.level, target: CONFIG.growth.levelCap, reward: {}, jump: { tab: 'heroes', heroTab: 'levelUp', heroId: hero.id } };
}
function stage(state: GameState): Goal | null {
  const next = state.highestCleared + 1;
  if (next > CONFIG.stages.length) return null;
  const config = stageConfig(next), chapter = CONFIG.stages.filter(entry => entry.chapter === config.chapter);
  const cleared = chapter.filter(entry => entry.index <= state.highestCleared).length;
  return { kind: 'stage', id: `stage:${config.id}`, title: config.isBoss ? `Defeat Boss ${config.id}` : `Clear stage ${config.id}`,
    value: cleared, target: chapter.length, reward: config.firstClearTickets ? { normal: config.firstClearTickets } : {}, jump: { tab: 'stages' } };
}
function progressRow(rows: QuestRow[], group: QuestGroup, kind: GoalKind, prefix: string): Goal | null {
  const row = rows.find(entry => entry.group === group && entry.status === 'In progress');
  return row ? { kind, id: `${kind}:${row.id}`, title: `${prefix}${row.title}`, value: row.value, target: row.target, reward: row.reward, jump: { tab: 'quests', questGroup: group } } : null;
}

/** Pick the next goal by `CONFIG.goals.priority`. Always returns something while the campaign or a quest is open. */
export function nextGoal(state: GameState): Goal | null {
  const rows = questRows(state);
  const sources: Record<GoalKind, () => Goal | null> = {
    guide: () => guide(state, rows),
    claim: () => { const row = rows.find(entry => entry.status === 'Claim'); return row ? claimGoal(row) : null; },
    evolve: () => evolve(state),
    levelUp: () => levelUp(state),
    stage: () => stage(state),
    daily: () => progressRow(rows, 'Daily', 'daily', 'Daily: '),
    milestone: () => progressRow(rows, 'Milestones', 'milestone', ''),
  };
  for (const kind of CONFIG.goals.priority) {
    const goal = sources[kind]();
    if (goal) return goal;
  }
  return null;
}

const staticQuestJumps: Record<string, GoalJump | null> = {
  battle: { tab: 'home' },
  formation: { tab: 'formation' },
  summon: { tab: 'recruit' },
  equip: { tab: 'heroes', heroTab: 'items' },
  journal: null,
  claim: null,
  levelUp: { tab: 'heroes', heroTab: 'levelUp' },
  evolve: { tab: 'heroes', heroTab: 'evolve' },
  clears: { tab: 'stages' },
  halls: { tab: 'stages' },
  upgrades: { tab: 'heroes', heroTab: 'items' },
  summons: { tab: 'recruit' },
  chapter: { tab: 'stages' },
  campaign: { tab: 'stages' },
  evolve2: { tab: 'heroes', heroTab: 'evolve' },
  evolve6: { tab: 'heroes', heroTab: 'evolve' },
  floor: { tab: 'stages' },
  pulls: { tab: 'recruit' },
};

/** Where an in-progress quest row's Go button jumps, or null when already on the right screen. */
export function questJump(questId: string, guideStepIndex: number): GoalJump | null {
  if (questId === 'graduate') {
    const step = guideSteps[guideStepIndex];
    return step ? questJump(step, guideStepIndex) : null;
  }
  const jump = staticQuestJumps[questId];
  return jump ? { ...jump } : null;
}

/** High-signal alert counts for the compact taskbar Menu button pip. Strictly read-only. */
export interface CompactMenuAlerts {
  pip: 'blue' | 'gold' | null;
  count: number;
  chests: number;
  quests: number;
  pulls: number;
  evolves: number;
}

export function compactMenuAlerts(state: GameState): CompactMenuAlerts {
  const chests = state.pendingChoice?.length ?? 0;
  const quests = questRows(state).filter(row => row.status === 'Claim').length;
  const pulls = Math.max(state.tickets, state.eliteTickets) >= CONFIG.gacha.costTickets ? 1 : 0;
  const evolves = state.roster.filter(hero => hero.evolve < 6 && !evolveReason(state, { type: 'evolveHero', heroId: hero.id, rank: hero.evolve + 1 })).length;
  const count = chests + quests + pulls + evolves;
  const pip = chests > 0 ? 'blue' : count > 0 ? 'gold' : null;
  return { pip, count, chests, quests, pulls, evolves };
}
