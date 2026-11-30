import { pathToFileURL } from 'node:url';
import { CONFIG, heroConfig, type AltarOffer, parseV14Flag, setSalvageRules, setV14Rules, ticksForSeconds } from '../src/config';
import { createState, input, step } from '../src/core/game';
import { stars, unlockedFloors } from '../src/core/halls';
import { applyHeroRite, recipe, releaseProtection, spareReason, type Star } from '../src/core/hero-progression';
import { emptyMaterials, type GameState, type HeroRite, type HallId } from '../src/core/model';
import { applySkillRank } from '../src/core/skill-tomes';
import { altarShelf, applyAltarAction } from '../src/core/shard-altar';
import { claimQuest, questRows, setQuestDay } from '../src/core/quests';
import { pull } from '../src/core/economy';
import { referencePolicy } from '../src/core/policy';
import { applyOffline } from '../src/core/save';

function startAccount(seed: number, postCampaign: boolean) {
  const state = createState(seed);
  if (!postCampaign) return state;
  state.highestCleared = CONFIG.stages.length;
  state.progress = { kind: 'COMPLETE', stage: state.highestCleared };
  for (const hero of state.roster) { hero.level = 35; hero.stars = CONFIG.growth.starMax; }
  return state;
}

/** At each settlement, work on the lowest party rank first and craft only missing ingredients. */
function spendOnParty(state: GameState, spending: Record<HeroRite['rite'], number>) {
  function buy(rite: HeroRite['rite'], step: number, heroId?: string, heroFood: string[] = []) {
    const cost = recipe(rite, step);
    if (!cost || !applyHeroRite(state, { type: 'heroRite', rite, step, heroId, acolytes: cost.food - heroFood.length, heroFood })) return false;
    spending[rite] += cost.gold;
    return true;
  }
  function craft(star: Star, count: number): boolean {
    if (state.materials.acolytes[star] >= count) return true;
    if (star === 1) return false;
    const lower = (star - 1) as Star;
    while (state.materials.acolytes[star] < count) {
      if (!craft(lower, CONFIG.heroProgression.mergeFood) || !buy('merge', lower)) return false;
    }
    return true;
  }
  const deployed = state.party.map(unit => unit.sourceId);
  const party = state.partyIds.map(id => state.roster.find(hero => hero.id === id)!)
    .sort((a, b) => (a.anointRank ?? 0) - (b.anointRank ?? 0) || a.stars - b.stars);
  for (const hero of party) {
    while (hero.pendingStars && buy('copy', hero.stars, hero.id)) { /* redeem reserved stars */ }
    if (hero.stars < CONFIG.growth.starMax) {
      const cost = recipe('food', hero.stars)!;
      if (hero.pendingStars || state.gold < cost.gold) continue;
      const short = Math.max(0, cost.food - state.materials.acolytes[cost.star]);
      const spares = state.roster.filter(h => !h.pendingStars && !spareReason(h, cost.star, [...state.partyIds, ...deployed])).slice(0, short).map(h => h.id);
      if (craft(cost.star, cost.food - spares.length)) buy('food', hero.stars, hero.id, spares);
    } else {
      const next = (hero.anointRank ?? 0) + 1, cost = recipe('anoint', next);
      if (cost && craft(cost.star, cost.food)) buy('anoint', next, hero.id);
    }
  }
}

/** Both ladders start empty. The controlled late-game start also measures a full week of hall rates. */
export function endgameEconomy(seed = 1, days = 7, openSeconds = CONFIG.referencePlayer.openHoursPerDay * 3600, postCampaign = true) {
  const state = startAccount(seed, postCampaign), cursor = { revision: -1 };
  const online = { embers: 0, hexes: 0, tickets: 0, ...emptyMaterials() };
  const daily = [];
  const questRewards = { gold: 0, normal: 0, elite: 0, shards: 0 };
  const openingTickets = state.tickets;
  function visitJournal(day: number) {
    for (const row of questRows(state)) {
      if (!claimQuest(state, row.id, day)) continue;
      for (const key of ['gold', 'normal', 'elite', 'shards'] as const) questRewards[key] += row.reward[key] ?? 0;
    }
  }
  const spending = { copy: 0, food: 0, merge: 0, anoint: 0, skills: 0, purchases: 0, refreshes: 0 };
  const altar = { releases: 0, shardsReleased: 0, shardsSpent: 0, bought: { acolyte3: 0, acolyte4: 0, tome: 0, ticket: 0 } };
  function visitAltar(day: number) {
    if (!trainees.length) return;
    const protectedIds = [...state.partyIds, ...state.party.map(unit => unit.sourceId), ...trainees];
    for (const hero of state.roster) {
      if (hero.stars !== 1 || hero.pendingStars || hero.skillRank || releaseProtection(hero, protectedIds)) continue;
      if (!['common', 'rare'].includes(heroConfig(hero.id).rarity)) continue;
      const before = state.shards;
      if (applyAltarAction(state, { type: 'releaseHero', heroId: hero.id })) {
        altar.releases++;
        altar.shardsReleased += state.shards - before;
      }
    }
    const party = state.roster.filter(h => trainees.includes(h.id));
    const wanted: AltarOffer[] = [];
    if (!state.materials.tomes && party.some(h => (h.skillRank ?? 0) < CONFIG.skillTomes.ranks.length)) wanted.push('tome');
    if (party.some(h => (h.anointRank ?? 0) < CONFIG.heroProgression.anointGold.length)) wanted.push('acolyte4', 'acolyte3');
    if (!wanted.length) wanted.push('ticket');
    const affordable = (extraGold: number) => wanted.filter(id => {
      const price = CONFIG.shardAltar.prices[id];
      return state.shards >= price.shards && state.gold >= price.gold + extraGold;
    });
    let shelf = altarShelf(state, day);
    if (!affordable(0).some(id => shelf.offers.some(row => row.id === id)) && affordable(CONFIG.shardAltar.refreshGold).length) {
      if (applyAltarAction(state, { type: 'refreshAltar', day, refresh: shelf.refresh })) spending.refreshes += CONFIG.shardAltar.refreshGold;
      shelf = altarShelf(state, day);
    }
    for (const offer of affordable(0)) {
      if (applyAltarAction(state, { type: 'buyAltar', day, refresh: shelf.refresh, offer })) {
        altar.bought[offer]++;
        spending.purchases += CONFIG.shardAltar.prices[offer].gold;
        altar.shardsSpent += CONFIG.shardAltar.prices[offer].shards;
      }
    }
  }
  let trainees: string[] = [];
  let tomesSpent = 0;
  function settle() {
    spendOnParty(state, spending);
    if (state.highestCleared < CONFIG.stages.length) return;
    if (!trainees.length) trainees = [...state.partyIds];
    const heroes = state.roster.filter(hero => trainees.includes(hero.id)).sort((a, b) => (a.skillRank ?? 0) - (b.skillRank ?? 0));
    for (const hero of heroes) {
      const rank = (hero.skillRank ?? 0) + 1, goldBefore = state.gold, tomesBefore = state.materials.tomes;
      if (applySkillRank(state, { type: 'rankSkill', heroId: hero.id, rank })) {
        spending.skills += goldBefore - state.gold;
        tomesSpent += tomesBefore - state.materials.tomes;
      }
    }
  }
  for (let day = 1; day <= days; day++) {
    setQuestDay(state, day);
    const hall: HallId = day % 2 ? 'embers' : 'hexes';
    const away = day > 1 ? applyOffline(state, (24 * 3600 - openSeconds) * 1000) : null;
    referencePolicy(state, cursor);
    settle();
    const stop = state.tick + ticksForSeconds(openSeconds);
    while (state.tick < stop) {
      referencePolicy(state, cursor);
      const floor = Math.min(8, unlockedFloors(state, hall));
      if (state.highestCleared === CONFIG.stages.length && (state.progress.kind !== 'HALL' || state.progress.floor !== floor || state.progress.hall !== hall))
        input(state, { type: 'pinHall', hall, floor });
      const clears = state.stats.clears, tickets = state.tickets;
      // Observe each settlement before the next spend or target change.
      const before = state.progress.kind === 'HALL' && state.phase.kind === 'farmPad' && state.tick + 1 >= state.phase.settleAtTick ? structuredClone(state.materials) : null;
      step(state);
      if (state.stats.clears > clears && before && state.progress.kind === 'HALL' && state.progress.activeFloor) {
        online[hall]++;
        online.tickets += state.tickets - tickets;
        online.tomes += state.materials.tomes - before.tomes;
        for (const star of stars) online.acolytes[star] += state.materials.acolytes[star] - before.acolytes[star];
      }
      if (state.stats.clears > clears) settle();
    }
    referencePolicy(state, cursor);
    visitAltar(day);
    if (day === 1) input(state, { type: 'skipGuide', step: state.quests.step, all: true });
    // Spending the day's rewards can finish a milestone or another daily.
    do {
      visitJournal(day);
      while (state.eliteTickets >= CONFIG.gacha.costTickets) pull(state, 'elite');
      referencePolicy(state, cursor);
    } while (questRows(state).some(row => row.status === 'Claim'));
    daily.push({ day, hall, floorsCleared: state.halls.best[hall].length, offlineClears: away?.clears ?? 0,
      offlineGold: away?.gold ?? 0, gold: state.gold, anointSpent: spending.anoint, skillSpent: spending.skills,
      party: state.partyIds.map(id => { const hero = state.roster.find(h => h.id === id)!; return { id, stars: hero.stars, rank: hero.anointRank ?? 0 }; }) });
  }
  return { seed, days, openSeconds, postCampaign, campaignCleared: state.highestCleared, earned: state.stats.goldEarned, spent: state.stats.goldEarned - state.gold,
    ticketsEarned: { normal: state.tickets - openingTickets + (state.stats.pulls - state.elite.pulls) * CONFIG.gacha.costTickets,
      elite: state.eliteTickets + state.elite.pulls * CONFIG.gacha.costTickets }, questRewards,
    spending, altar: { ...altar, shardsLeft: state.shards }, tomesSpent, trainees: trainees.map(id => ({ id, rank: state.roster.find(h => h.id === id)?.skillRank ?? 0 })), online, materials: state.materials, bestSeconds: state.halls.best, daily };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setV14Rules(parseV14Flag('all')); setSalvageRules('design');
  console.log(JSON.stringify(endgameEconomy(1, 7, CONFIG.referencePlayer.openHoursPerDay * 3600, !process.argv.includes('--fresh')), null, 2));
}
