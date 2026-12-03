import { CONFIG, altarOfferSchema, heroConfig, type AltarOffer } from '../config';
import { goldChange } from './events';
import { releaseProtection } from './hero-progression';
import type { Action, GameState } from './model';
import { random } from './rng';
import { releaseTomeYield } from './skill-tomes';

export type AltarAction = Extract<Action, { type: 'releaseHero' | 'buyAltar' | 'refreshAltar' }>;
type Account = Pick<GameState, 'gold' | 'shards' | 'partyIds' | 'roster'>;
const rules = CONFIG.shardAltar;

export function releasePayout(id: string) {
  const rarity = heroConfig(id).rarity;
  return { shards: rules.releaseShards[rarity], tomes: releaseTomeYield(rarity), essence: rarity === 'common' || rarity === 'rare' ? rules.releaseShards[rarity] : 0 };
}

/** The shelf has its own daily shuffle. Refresh advances a window so a different offer always enters. */
export function altarShelf(state: Pick<GameState, 'seed' | 'altar'>, utcDay: number) {
  const day = Math.max(utcDay, state.altar?.day ?? 0);
  const saved = state.altar?.day === day ? state.altar : undefined;
  const refresh = saved?.refresh ?? 0;
  const pool = [...altarOfferSchema.options];
  const stream = { rng: state.seed ^ Math.imul(day + 1, 0x9e3779b1) ^ 0x414c5452 };
  for (let end = pool.length - 1; end > 0; end--) {
    const i = Math.floor(random(stream) * (end + 1));
    [pool[i], pool[end]] = [pool[end]!, pool[i]!];
  }
  const offers = Array.from({ length: rules.offerCount }, (_, index) => {
    const id = pool[(refresh % pool.length + index) % pool.length]!;
    return { id, stock: rules.stock - (saved?.sold[id] ?? 0), ...rules.prices[id] };
  });
  return { day, refresh, offers };
}
export type AltarShelf = ReturnType<typeof altarShelf>;

export function altarReason(state: Account, deployed: readonly string[], shelf: AltarShelf, action: AltarAction): string | undefined {
  if (action.type === 'releaseHero') {
    const hero = state.roster.find(h => h.id === action.heroId);
    return hero ? releaseProtection(hero, [...state.partyIds, ...deployed]) : 'Choose an owned bench hero.';
  }
  if (action.day !== shelf.day || action.refresh !== shelf.refresh) return 'The shop has changed. Review the new stock.';
  let gold = rules.refreshGold;
  if (action.type === 'buyAltar') {
    const offer = shelf.offers.find(row => row.id === action.offer);
    if (!offer?.stock) return 'Offer sold out or unavailable.';
    if (state.shards < offer.shards) return `Need ${offer.shards - state.shards} more shards.`;
    gold = offer.gold;
  }
  if (state.gold < gold) return `Need ${(gold - state.gold).toLocaleString('en-US')} more gold.`;
}

export function applyAltarAction(state: GameState, action: AltarAction): boolean {
  const shelf = altarShelf(state, action.type === 'releaseHero' ? 0 : action.day);
  if (altarReason(state, state.party.map(unit => unit.sourceId), shelf, action)) return false;
  if (action.type === 'releaseHero') {
    const payout = releasePayout(action.heroId);
    state.roster = state.roster.filter(h => h.id !== action.heroId);
    state.shards += payout.shards;
    state.materials.tomes += payout.tomes;
    state.materials.essence += payout.essence;
    state.economyRevision++;
    return true;
  }
  if (action.type === 'refreshAltar') {
    state.altar = { day: shelf.day, refresh: shelf.refresh + 1, sold: {} };
    goldChange(state, -rules.refreshGold, 'altarRefresh');
    return true;
  }
  if (state.altar?.day !== shelf.day) state.altar = { day: shelf.day, refresh: 0, sold: {} };
  const id: AltarOffer = action.offer;
  state.altar.sold[id] = (state.altar.sold[id] ?? 0) + 1;
  state.shards -= rules.prices[id].shards;
  goldChange(state, -rules.prices[id].gold, 'altarPurchase');
  switch (id) {
    case 'rationBasic': state.materials.rations.basic += 10; break;
    case 'rationFine': state.materials.rations.fine += 5; break;
    case 'tome': state.materials.tomes++; break;
    case 'ticket': state.tickets++; break;
  }
  return true;
}
