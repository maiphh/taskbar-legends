import { describe, expect, it } from 'vitest';
import { CONFIG, TICK_MS } from '../src/config';
import { createState, input, load, snapshot, step } from '../src/core/game';
import { nextGoal } from '../src/core/goals';
import { actionSchema, cloneState, parseState } from '../src/core/model';
import { claimQuest, guideSteps, migrateGuide, questRows, questStateSchema, skipGuide } from '../src/core/quests';
import { applyOffline, decodeSave, makeSave } from '../src/core/save';
import { frameBudget, settleVisibleFrame } from '../src/frame-budget';
import { gainLabel, rewardGains, walletGains } from '../src/reward-feedback';

describe('guided first ten minutes', () => {
  it('teaches the 1.17 loop in eight steps and ends on Level Up and Evolve', () => {
    expect(guideSteps).toEqual(['battle', 'formation', 'summon', 'equip', 'journal', 'claim', 'levelUp', 'evolve']);
    for (const id of guideSteps) expect(CONFIG.quests.newbie[id]).toBeDefined();
  });

  it('completes the evolve step by evolving as well as by opening Evolve', () => {
    const s = createState(3);
    s.quests.step = guideSteps.indexOf('evolve');
    const hero = s.roster.find(entry => s.partyIds.includes(entry.id))!;
    hero.stones = 1; s.gold = CONFIG.heroProgression.evolveGold[0]!;
    input(s, { type: 'evolveHero', heroId: hero.id, rank: 1 });
    expect(hero.evolve).toBe(1);
    expect(s.quests.step).toBe(guideSteps.length);
  });

  it('skips one step or the rest, and new saves start at step 1 while migrated saves count it done', () => {
    const s = createState(4);
    expect(s.quests.step).toBe(0);
    skipGuide(s, 0, false);
    expect([s.quests.step, s.quests.skipped]).toEqual([1, ['battle']]);
    skipGuide(s, 0, true); // stale step number: ignored
    expect(s.quests.step).toBe(1);
    skipGuide(s, 1, true);
    expect(s.quests.step).toBe(guideSteps.length);
    expect(questRows(s).find(row => row.id === 'graduate')?.status).toBe('Claim');
    expect(questStateSchema.parse(undefined).step).toBe(guideSteps.length);
  });

  it('loads a pre-1.17 quest state that skipped the old gear-upgrade step', () => {
    const quests = { step: 5, skipped: ['upgrade', 'journal'], claimed: [], day: 0, daily: { clears: 0, halls: 0, upgrades: 0, summons: 0 }, bestEvolve: 0 };
    expect(questStateSchema.parse(quests).skipped).toEqual(['journal']);
  });

  it('moves a pre-1.17 walkthrough onto the new steps: finished stays finished, in-progress resumes the same lesson', () => {
    const base = { claimed: [], day: 0, daily: { clears: 0, halls: 0, upgrades: 0, summons: 0 }, bestEvolve: 0 };
    const done = migrateGuide({ ...base, step: 7, skipped: ['battle', 'formation', 'summon', 'equip', 'upgrade', 'journal', 'claim'] });
    expect(done).toMatchObject({ step: guideSteps.length, skipped: ['battle', 'formation', 'summon', 'equip', 'journal', 'claim', 'levelUp', 'evolve'] });
    expect(migrateGuide({ ...base, step: 7, skipped: [] })).toMatchObject({ step: guideSteps.length, skipped: ['levelUp', 'evolve'] });
    expect(migrateGuide({ ...base, step: 2, skipped: [] }).step).toBe(2);
    expect(migrateGuide({ ...base, step: 4, skipped: [] }).step).toBe(guideSteps.indexOf('journal'));
    expect(migrateGuide({ ...base, step: 6, skipped: [] }).step).toBe(guideSteps.indexOf('claim'));
  });

  it('keeps graduation claimable for a v3 save that finished the old walkthrough', () => {
    const s = createState(11);
    const raw = JSON.parse(makeSave(s, 1000));
    raw.format = 'taskbar-legends-save-v3';
    raw.state.version = 3;
    raw.state.quests = { ...raw.state.quests, step: 7, skipped: [] };
    raw.state.roster = raw.state.roster.map((hero: Record<string, unknown>) => { const old: Record<string, unknown> = { ...hero, stars: 1 }; delete old.evolve; delete old.stones; return old; });
    raw.state.materials = { tomes: 0, acolytes: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 } };
    const loaded = decodeSave(raw).state;
    expect(loaded.quests.step).toBe(guideSteps.length);
    expect(questRows(loaded).find(row => row.id === 'graduate')?.status).toBe('Claim');
  });

  it('credits Basic Rations from a guide reward so the Level Up step is reachable', () => {
    const s = createState(5);
    s.quests.step = guideSteps.indexOf('claim');
    s.quests.skipped = [];
    const before = s.materials.rations.basic;
    expect(claimQuest(s, 'battle', 0)).toBe(true);
    expect(s.materials.rations.basic).toBe(before + (CONFIG.quests.newbie.battle.basic ?? 0));
    expect(s.quests.step).toBe(guideSteps.indexOf('levelUp'));
  });
});

describe('next goal', () => {
  it('shows the current walkthrough step with its position and reward', () => {
    const goal = nextGoal(createState(1))!;
    expect(goal).toMatchObject({ kind: 'guide', id: 'guide:battle', step: { index: 1, total: guideSteps.length }, reward: CONFIG.quests.newbie.battle, jump: { tab: 'home' } });
  });

  it('points the Level Up step at a Ration reward when the bag is empty', () => {
    const s = createState(1);
    s.quests.step = guideSteps.indexOf('levelUp'); s.quests.skipped = [];
    s.materials.rations = { basic: 0, fine: 0, rich: 0 };
    s.stats.clears = 1;
    expect(nextGoal(s)).toMatchObject({ kind: 'guide', title: 'Claim Rations: Clear your first battle', jump: { tab: 'quests', questGroup: 'Newbie' } });
    s.quests.claimed.push('battle', 'equip');
    expect(nextGoal(s)?.jump).toEqual({ tab: 'home' });
    s.materials.rations.basic = 2;
    expect(nextGoal(s)).toMatchObject({ title: 'Level Up a hero with Rations', jump: { tab: 'heroes', heroTab: 'levelUp' } });
  });

  it('follows the configured priority after the walkthrough: claim, evolve, level up, stage', () => {
    expect(CONFIG.goals.priority).toEqual(['guide', 'claim', 'evolve', 'levelUp', 'stage', 'daily', 'milestone']);
    const s = createState(2);
    skipGuide(s, 0, true);
    expect(nextGoal(s)).toMatchObject({ kind: 'claim', id: 'claim:graduate', reward: { elite: 10 } });
    claimQuest(s, 'graduate', 0);
    expect(nextGoal(s)).toMatchObject({ kind: 'stage', title: 'Clear stage 1-1', jump: { tab: 'stages' } });
    const hero = s.roster.find(entry => s.partyIds.includes(entry.id))!;
    s.materials.rations.basic = 1;
    expect(nextGoal(s)).toMatchObject({ kind: 'levelUp', jump: { tab: 'heroes', heroTab: 'levelUp' } });
    hero.stones = 1; s.gold = CONFIG.heroProgression.evolveGold[0]!;
    expect(nextGoal(s)).toMatchObject({ kind: 'evolve', id: `evolve:${hero.id}:1`, jump: { tab: 'heroes', heroTab: 'evolve', heroId: hero.id } });
  });

  it('is read-only', () => {
    const s = createState(9), before = snapshot(s);
    nextGoal(s);
    expect(snapshot(s)).toBe(before);
  });
});

describe('speed toggle', () => {
  const cap = CONFIG.runtime.maxFrameDeltaSeconds * 1000;

  it('multiplies simulated ticks per real second and keeps the wall-time debt unchanged', () => {
    for (const speed of [1, 2, 3] as const) {
      const budget = frameBudget(100, 0, false, speed);
      expect(budget.ticks).toBe(Math.floor(100 * speed / TICK_MS));
      expect(budget.unsimulatedMs).toBe(0);
      const hitch = frameBudget(cap + 900, 0, false, speed);
      expect(hitch.unsimulatedMs).toBe(900);
      expect(hitch.ticks).toBe(Math.floor(cap * speed / TICK_MS));
    }
    expect(frameBudget(100, 0, true, 3).ticks).toBe(0);
  });

  it('stamps the same saved-at time at every speed, so offline time cannot be claimed twice', () => {
    const stamps = ([1, 2, 3] as const).map(speed => {
      const s = createState(6);
      let session = { accumulatorMs: 0, unsimulatedDebtMs: 0 }, saved = 0;
      for (let i = 1; i <= 120; i++) { const frame = settleVisibleFrame(s, session, i % 40 ? 16 : 1200, 10_000 + i * 16, false, speed); session = frame; saved = frame.savedAtMs; }
      return { saved, debt: session.unsimulatedDebtMs, tick: s.tick };
    });
    expect(new Set(stamps.map(entry => entry.saved)).size).toBe(1);
    expect(new Set(stamps.map(entry => entry.debt)).size).toBe(1);
    expect(stamps[1]!.tick).toBeGreaterThanOrEqual(2 * stamps[0]!.tick - 2);
    expect(stamps[2]!.tick).toBeGreaterThanOrEqual(3 * stamps[0]!.tick - 3);
  });

  it('stays deterministic: frames at 3x reach the same state as stepping the same number of ticks', () => {
    const fast = createState(7), direct = createState(7);
    let session = { accumulatorMs: 0, unsimulatedDebtMs: 0 }, ticks = 0;
    for (let i = 0; i < 300; i++) { const frame = settleVisibleFrame(fast, session, 16, i * 16, false, 3); session = frame; ticks += frame.ticks; }
    step(direct, ticks);
    expect(snapshot(fast)).toBe(snapshot(direct));
  });

  it('leaves offline rewards independent of speed', () => {
    const base = createState(8);
    step(base, 2000);
    const results = ([1, 2, 3] as const).map(speed => {
      const s = cloneState(base); input(s, { type: 'setSpeed', speed });
      const result = applyOffline(s, 3 * 3_600_000);
      return { gold: result.gold, xp: result.xp, clears: result.clears, tick: s.tick, wallet: s.gold };
    });
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });

  it('persists the choice in the save and defaults old saves to 1x', () => {
    const s = createState(10);
    input(s, { type: 'setSpeed', speed: 3 });
    expect(decodeSave(JSON.parse(makeSave(s, 1000))).state.speed).toBe(3);
    expect(load(JSON.parse(snapshot(s))).speed).toBe(3);
    const old = JSON.parse(snapshot(s)); delete old.speed;
    expect(parseState(old).speed).toBe(1);
    expect(actionSchema.safeParse({ type: 'setSpeed', speed: 4 }).success).toBe(false);
  });
});

describe('reward feedback', () => {
  it('lists only gains, with Stones named after their hero', () => {
    const before = { gold: 100, tickets: 1, eliteTickets: 0, shards: 5, materials: { tomes: 0, rations: { basic: 0, fine: 0, rich: 0 } }, roster: [{ id: 'priest', stones: 0 }] };
    const after = { ...before, gold: 40, tickets: 2, materials: { tomes: 0, rations: { basic: 3, fine: 0, rich: 0 } }, roster: [{ id: 'priest', stones: 1 }] };
    expect(walletGains(before, after).map(gainLabel)).toEqual(['+1 Normal ticket', '+3 Basic Rations', '+1 Priest Stone']);
    expect(rewardGains({ gold: 150, basic: 3 }).map(gainLabel)).toEqual(['+150 gold', '+3 Basic Rations']);
  });
});
