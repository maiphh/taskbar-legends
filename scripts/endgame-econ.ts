import { pathToFileURL } from 'node:url';
import { CONFIG, parseV14Flag, setSalvageRules, setV14Rules, ticksForSeconds } from '../src/config';
import { createState, input, step } from '../src/core/game';
import { stars, unlockedFloors } from '../src/core/halls';
import { emptyMaterials, type HallId } from '../src/core/model';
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

/** Both ladders start empty. The controlled late-game start also measures a full week of hall rates. */
export function endgameEconomy(seed = 1, days = 7, openSeconds = CONFIG.referencePlayer.openHoursPerDay * 3600, postCampaign = true) {
  const state = startAccount(seed, postCampaign), cursor = { revision: -1 };
  const online = { embers: 0, hexes: 0, tickets: 0, ...emptyMaterials() };
  const daily = [];
  for (let day = 1; day <= days; day++) {
    const hall: HallId = day % 2 ? 'embers' : 'hexes';
    const away = day > 1 ? applyOffline(state, (24 * 3600 - openSeconds) * 1000) : null;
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
    }
    referencePolicy(state, cursor);
    daily.push({ day, hall, floorsCleared: state.halls.best[hall].length, offlineClears: away?.clears ?? 0,
      offlineGold: away?.gold ?? 0, gold: state.gold });
  }
  return { seed, days, openSeconds, postCampaign, campaignCleared: state.highestCleared, earned: state.stats.goldEarned, spent: state.stats.goldEarned - state.gold,
    online, materials: state.materials, bestSeconds: state.halls.best, daily };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setV14Rules(parseV14Flag('all')); setSalvageRules('design');
  console.log(JSON.stringify(endgameEconomy(1, 7, CONFIG.referencePlayer.openHoursPerDay * 3600, !process.argv.includes('--fresh')), null, 2));
}
