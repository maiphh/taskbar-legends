import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createState, input, step } from '../src/core/game';
import { claimQuest, guideSteps, questRows, setQuestDay } from '../src/core/quests';
import { decodeSave, makeSave } from '../src/core/save';

it('loads the item-4 save with 17 Normal tickets and one claimable graduation reward', () => {
  const old = JSON.parse(readFileSync(new URL('./fixtures/save-v2-pre-quests.json', import.meta.url), 'utf8'));
  const s = decodeSave(old).state;
  expect([s.tickets, s.eliteTickets, s.elite.pulls, s.elite.foundLegendary]).toEqual([17, 0, 0, false]);
  expect(s.quests.step).toBe(guideSteps.length);
  expect(questRows(s).filter(row => row.status === 'Claim').map(row => row.id)).toEqual(['graduate']);
  expect(claimQuest(s, 'graduate', 0)).toBe(true);
  const resumed = decodeSave(JSON.parse(makeSave(s, 100))).state;
  expect(claimQuest(resumed, 'graduate', 0)).toBe(false);
  expect(resumed.eliteTickets).toBe(10);
});

it('advances only the current guide step on a successful action and persists the final claim', () => {
  const s = createState(12);
  input(s, { type: 'openQuests' });
  expect(s.quests.step).toBe(0);
  while (!s.stats.clears && s.tick < 5000) step(s);
  expect(s.quests.step).toBe(1);
  input(s, { type: 'autoParty' });
  input(s, { type: 'pull' });
  expect(s.quests.step).toBe(3);
  const gear = s.inventory[0]!;
  const wearer = s.roster.find(h => h.equipment[gear.slot] === gear.id)!;
  input(s, { type: 'equip', heroId: wearer.id, gearId: gear.id });
  expect(s.quests.step).toBe(3);
  input(s, { type: 'equip', heroId: s.roster.find(h => h.id !== wearer.id)!.id, gearId: gear.id });
  expect(s.quests.step).toBe(4);
  input(s, { type: 'upgrade', gearId: gear.id });
  expect(s.quests.step).toBe(4);
  input(s, { type: 'openQuests' });
  expect(s.quests.step).toBe(5);
  const rations = s.materials.rations.basic;
  input(s, { type: 'claimQuest', id: 'battle', day: 0 });
  expect(s.quests.step).toBe(6);
  expect(s.materials.rations.basic).toBe(rations + 2);
  input(s, { type: 'feedRations', heroId: s.partyIds[0]!, mode: 'next' });
  expect(s.quests.step).toBe(7);
  input(s, { type: 'openEvolve' });
  expect(s.quests.step).toBe(guideSteps.length);
  expect(questRows(s).find(q => q.id === 'graduate')?.status).toBe('Claim');
  expect(claimQuest(s, 'graduate', 0)).toBe(true);
  expect(claimQuest(s, 'graduate', 0)).toBe(false);
  expect(s.eliteTickets).toBe(10);
});

it('preserves an old account’s earned milestones after the qualifying bench hero leaves', () => {
  const old = JSON.parse(readFileSync(new URL('./fixtures/save-v2-pre-quests.json', import.meta.url), 'utf8'));
  const veteran = old.state.roster.find((hero: { id: string }) => !old.state.partyIds.includes(hero.id));
  veteran.stars = 6;
  veteran.anointRank = 3;
  const s = decodeSave(old).state;
  input(s, { type: 'releaseHero', heroId: veteran.id });
  expect(s.roster.some(hero => hero.id === veteran.id)).toBe(false);
  expect(claimQuest(s, 'evolve6', 0)).toBe(true);
  expect(claimQuest(s, 'evolve2', 0)).toBe(true);
});

it('skips one step or the remainder, retaining completed rewards and rejecting stale skips', () => {
  const s = createState(2);
  input(s, { type: 'skipGuide', step: 0, all: false });
  input(s, { type: 'skipGuide', step: 0, all: false });
  expect(s.quests.step).toBe(1);
  input(s, { type: 'autoParty' });
  input(s, { type: 'skipGuide', step: 2, all: true });
  expect(questRows(s).filter(q => q.status === 'Claim').map(q => q.id)).toEqual(['graduate', 'formation']);
  expect(claimQuest(s, 'battle', 0)).toBe(false);
});

it('resets daily progress and claims at UTC rollover, ignoring stale claims and clock rollback', () => {
  const s = createState(8);
  setQuestDay(s, 17);
  input(s, { type: 'pull' });
  expect(s.quests.daily.summons).toBe(1);
  expect(claimQuest(s, 'summons', 17)).toBe(true);
  expect(claimQuest(s, 'summons', 17)).toBe(false);
  setQuestDay(s, 18);
  expect(s.quests.daily.summons).toBe(0);
  input(s, { type: 'pull' });
  setQuestDay(s, 17);
  expect(claimQuest(s, 'summons', 17)).toBe(false);
  expect(claimQuest(s, 'summons', 18)).toBe(true);
});
