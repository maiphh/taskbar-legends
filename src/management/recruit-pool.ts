import { CONFIG, type AltarOffer, type Rarity } from '../config';
import { ticketRates } from '../core/economy';
import type { TicketType } from '../core/model';
import { getPartyHeroDefinition } from '../core/party-definitions';
import { altarReason } from '../core/shard-altar';
import { shortHeroName } from '../pixel-ui';
import type { ManagementSnapshot } from './authority';

export type PoolHeroRole = ReturnType<typeof getPartyHeroDefinition>['role'];

export interface RecruitPoolHero {
  id: string;
  name: string;
  rarity: Rarity;
  role: PoolHeroRole;
  owned: boolean;
  level: number;
  evolve: number;
  stones: number;
  inParty: boolean;
}

export interface RecruitPoolTier {
  rarity: Rarity;
  rate: number;
  ownedCount: number;
  totalCount: number;
  heroes: RecruitPoolHero[];
}

export interface RecruitPoolSummary {
  ticket: TicketType;
  ownedCount: number;
  totalCount: number;
  remainingUnowned: number;
  tiers: RecruitPoolTier[];
}

const DESCENDING_RARITIES: readonly Rarity[] = ['legendary', 'epic', 'rare', 'common'];

/** Live summary of every hero eligible in the selected recruit ticket pool, grouped by descending rarity. */
export function recruitPoolSummary(
  state: Pick<ManagementSnapshot, 'roster' | 'partyIds'>,
  ticket: TicketType,
): RecruitPoolSummary {
  const rates = ticketRates[ticket];
  const ownedById = new Map(state.roster.map(hero => [hero.id, hero]));
  const partySet = new Set(state.partyIds);
  const tiers: RecruitPoolTier[] = [];
  let ownedCount = 0;
  let totalCount = 0;

  for (const rarity of DESCENDING_RARITIES) {
    const rate = rates[rarity];
    if (rate <= 0) continue;
    const eligible = CONFIG.heroes.filter(hero => hero.rarity === rarity);
    if (!eligible.length) continue;
    const heroes: RecruitPoolHero[] = eligible.map(hero => {
      const owned = ownedById.get(hero.id);
      return {
        id: hero.id,
        name: shortHeroName(hero.id),
        rarity: hero.rarity,
        role: getPartyHeroDefinition(hero.id).role,
        owned: owned !== undefined,
        level: owned?.level ?? 0,
        evolve: owned?.evolve ?? 0,
        stones: owned?.stones ?? 0,
        inParty: partySet.has(hero.id),
      };
    });
    const tierOwned = heroes.filter(hero => hero.owned).length;
    ownedCount += tierOwned;
    totalCount += heroes.length;
    tiers.push({
      rarity,
      rate,
      ownedCount: tierOwned,
      totalCount: heroes.length,
      heroes,
    });
  }

  return {
    ticket,
    ownedCount,
    totalCount,
    remainingUnowned: totalCount - ownedCount,
    tiers,
  };
}

/** Current owned inventory count corresponding to a Shard Altar daily shop offer. */
export function altarOfferOwnedCount(
  state: Pick<ManagementSnapshot, 'materials' | 'tickets'>,
  offerId: AltarOffer,
): number {
  switch (offerId) {
    case 'rationBasic': return state.materials.rations.basic;
    case 'rationFine': return state.materials.rations.fine;
    case 'tome': return state.materials.tomes;
    case 'ticket': return state.tickets;
  }
}

/** True iff at least one in-stock Shard Altar offer can be purchased with current shards and gold. */
export function hasAffordableAltarOffer(
  state: Pick<ManagementSnapshot, 'gold' | 'shards' | 'partyIds' | 'roster' | 'deployedPartyIds' | 'altar'>,
): boolean {
  return state.altar.offers.some(offer =>
    !altarReason(state, state.deployedPartyIds, state.altar, {
      type: 'buyAltar',
      day: state.altar.day,
      refresh: state.altar.refresh,
      offer: offer.id,
    }),
  );
}
