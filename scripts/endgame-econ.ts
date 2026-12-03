import { pathToFileURL } from 'node:url';
import { CONFIG, heroConfig, parseV14Flag, setSalvageRules, setV14Rules, ticksForSeconds } from '../src/config';
import { createState, input, step } from '../src/core/game';
import { unlockedFloors } from '../src/core/halls';
import { releaseProtection, applyEvolve, applyFeed, evolveCost } from '../src/core/hero-progression';
import type { HallId } from '../src/core/model';
import { applySkillRank } from '../src/core/skill-tomes';
import { altarShelf, applyAltarAction } from '../src/core/shard-altar';
import { claimQuest, questRows, setQuestDay } from '../src/core/quests';
import { pull } from '../src/core/economy';
import { referencePolicy } from '../src/core/policy';
import { applyOffline } from '../src/core/save';

/** Deterministic late-game spend loop, including both material halls and offline returns. */
export function endgameEconomy(seed = 1, days = 7, openSeconds = CONFIG.referencePlayer.openHoursPerDay * 3600, postCampaign = true) {
  const state = createState(seed), cursor = { revision: -1 };
  if (postCampaign) {
    state.highestCleared = CONFIG.stages.length;
    state.progress = { kind: 'COMPLETE', stage: state.highestCleared };
    for (const hero of state.roster) hero.level = 35;
  }
  const openingTickets = state.tickets;
  const spending = { evolve: 0, skills: 0, purchases: 0, refreshes: 0 };
  const altar = { releases: 0, shardsReleased: 0, shardsSpent: 0, bought: { rationBasic: 0, rationFine: 0, tome: 0, ticket: 0 } };
  const questRewards = { gold: 0, normal: 0, elite: 0, shards: 0 };
  const daily: { day: number; hall: HallId; offlineGold: number; gold: number; evolveSpent: number; skillSpent: number; party: { id: string; level: number; evolve: number }[] }[] = [];
  const online = { embers: 0, hexes: 0, rations: { basic: 0, fine: 0, rich: 0 }, tomes: 0, tickets: 0 };
  let tomesSpent = 0;
  function settle() {
    for (const id of state.partyIds) {
      const hero = state.roster.find(h => h.id === id)!;
      while (hero.evolve < 6) {
        const cost = evolveCost(hero.evolve + 1)!;
        const useEssence = !hero.stones && ['common', 'rare'].includes(heroConfig(id).rarity);
        if (!applyEvolve(state, { type: 'evolveHero', heroId: id, rank: hero.evolve + 1, useEssence })) break;
        spending.evolve += cost.gold;
      }
      applyFeed(state, { type: 'feedRations', heroId: id, mode: 'cap' });
      const rank = (hero.skillRank ?? 0) + 1, goldBefore = state.gold, tomesBefore = state.materials.tomes;
      if (applySkillRank(state, { type: 'rankSkill', heroId: id, rank })) {
        spending.skills += goldBefore - state.gold; tomesSpent += tomesBefore - state.materials.tomes;
      }
    }
  }
  function visitAltar(day: number) {
    const protectedIds = [...state.partyIds, ...state.party.map(unit => unit.sourceId)];
    for (const hero of [...state.roster]) {
      if (hero.evolve || hero.stones || hero.skillRank || releaseProtection(hero, protectedIds) || !['common', 'rare'].includes(heroConfig(hero.id).rarity)) continue;
      const before = state.shards;
      if (applyAltarAction(state, { type: 'releaseHero', heroId: hero.id })) { altar.releases++; altar.shardsReleased += state.shards - before; }
    }
    let shelf = altarShelf(state, day);
    const wanted = state.materials.rations.basic < 10 ? 'rationBasic' : state.materials.rations.fine < 5 ? 'rationFine' : state.materials.tomes < 1 ? 'tome' : 'ticket';
    if (!shelf.offers.some(row => row.id === wanted) && state.gold >= CONFIG.shardAltar.refreshGold) {
      if (applyAltarAction(state, { type: 'refreshAltar', day, refresh: shelf.refresh })) spending.refreshes += CONFIG.shardAltar.refreshGold;
      shelf = altarShelf(state, day);
    }
    if (applyAltarAction(state, { type: 'buyAltar', day, refresh: shelf.refresh, offer: wanted })) {
      altar.bought[wanted]++; altar.shardsSpent += CONFIG.shardAltar.prices[wanted].shards; spending.purchases += CONFIG.shardAltar.prices[wanted].gold;
    }
  }
  for (let day = 1; day <= days; day++) {
    setQuestDay(state, day);
    const hall: HallId = day % 2 ? 'embers' : 'hexes';
    const away = day > 1 ? applyOffline(state, (86400 - openSeconds) * 1000) : null;
    referencePolicy(state, cursor); settle();
    const stop = state.tick + ticksForSeconds(openSeconds);
    while (state.tick < stop) {
      referencePolicy(state, cursor);
      const floor = Math.min(8, unlockedFloors(state, hall));
      if (floor > 0 && state.highestCleared === CONFIG.stages.length && (state.progress.kind !== 'HALL' || state.progress.floor !== floor || state.progress.hall !== hall)) input(state, { type: 'pinHall', hall, floor });
      const clears = state.stats.clears, tickets = state.tickets, before = structuredClone(state.materials);
      step(state);
      if (state.stats.clears > clears && state.progress.kind === 'HALL' && state.progress.activeFloor) {
        online[hall]++; online.tickets += state.tickets - tickets;
        online.tomes += state.materials.tomes - before.tomes;
        for (const size of ['basic', 'fine', 'rich'] as const) online.rations[size] += state.materials.rations[size] - before.rations[size];
        settle();
      }
    }
    referencePolicy(state, cursor); visitAltar(day);
    if (day === 1) input(state, { type: 'skipGuide', step: state.quests.step, all: true });
    for (const row of questRows(state)) if (claimQuest(state, row.id, day)) for (const key of ['gold','normal','elite','shards'] as const) questRewards[key] += row.reward[key] ?? 0;
    while (state.eliteTickets >= CONFIG.gacha.costTickets) pull(state, 'elite');
    daily.push({ day, hall, offlineGold: away?.gold ?? 0, gold: state.gold, evolveSpent: spending.evolve, skillSpent: spending.skills,
      party: state.partyIds.map(id => { const hero = state.roster.find(h => h.id === id)!; return { id, level: hero.level, evolve: hero.evolve }; }) });
  }
  return { seed, days, openSeconds, postCampaign, campaignCleared: state.highestCleared, earned: state.stats.goldEarned, spent: state.stats.goldEarned - state.gold,
    ticketsEarned: { normal: state.tickets - openingTickets + (state.stats.pulls - state.elite.pulls) * CONFIG.gacha.costTickets, elite: state.eliteTickets + state.elite.pulls * CONFIG.gacha.costTickets },
    questRewards, spending, altar: { ...altar, shardsLeft: state.shards }, tomesSpent, online, materials: state.materials, bestSeconds: state.halls.best, daily };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setV14Rules(parseV14Flag('all')); setSalvageRules('design');
  console.log(JSON.stringify(endgameEconomy(1, 7, CONFIG.referencePlayer.openHoursPerDay * 3600, !process.argv.includes('--fresh')), null, 2));
}
