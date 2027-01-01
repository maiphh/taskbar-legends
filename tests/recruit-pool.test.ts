import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { blankEquipment, ticketRates } from '../src/core/economy';
import { createState } from '../src/core/game';
import { emptyRunes } from '../src/core/model';
import { ManagementAuthority } from '../src/management/authority';
import { altarOfferOwnedCount, hasAffordableAltarOffer, recruitPoolSummary } from '../src/management/recruit-pool';
import { REVEAL_HERO_RECT, REVEAL_STAGE, revealCardControlId, revealCardRect } from '../src/pixel-ui';

function snapshotFrom(seed = 11, day = 0) {
  const state = createState(seed, { starterGear: false });
  const authority = new ManagementAuthority(state, false, undefined, () => day * 86_400_000);
  return { state, authority };
}

describe('recruitPoolSummary', () => {
  it('filters Normal pool to epic, rare, and common in descending order with live tallies and ownership details', () => {
    const state = createState(7, { starterGear: false });
    const tank = state.roster.find(hero => hero.id === state.partyIds[0])!;
    tank.level = 14;
    tank.evolve = 2;
    tank.stones = 3;
    // Add an epic hero on bench so epic tier has an owned entry too.
    state.roster.push({
      id: 'hk2',
      level: 9,
      xp: 0,
      evolve: 1,
      stones: 2,
      equipment: blankEquipment(),
      runes: emptyRunes(),
    });

    const summary = recruitPoolSummary(state, 'normal');
    const nonLegendaries = CONFIG.heroes.filter(hero => hero.rarity !== 'legendary');

    expect(summary.ticket).toBe('normal');
    expect(summary.tiers.map(tier => tier.rarity)).toEqual(['epic', 'rare', 'common']);
    expect(summary.tiers.every(tier => tier.rarity !== 'legendary')).toBe(true);
    expect(summary.totalCount).toBe(nonLegendaries.length);
    expect(summary.ownedCount).toBe(state.roster.length);
    expect(summary.remainingUnowned).toBe(nonLegendaries.length - state.roster.length);

    for (const tier of summary.tiers) {
      expect(tier.rate).toBe(ticketRates.normal[tier.rarity]);
      expect(tier.totalCount).toBe(CONFIG.heroes.filter(hero => hero.rarity === tier.rarity).length);
      expect(tier.ownedCount).toBe(tier.heroes.filter(hero => hero.owned).length);
    }

    const tankEntry = summary.tiers.flatMap(tier => tier.heroes).find(hero => hero.id === tank.id)!;
    expect(tankEntry).toMatchObject({
      id: tank.id,
      owned: true,
      level: 14,
      evolve: 2,
      stones: 3,
      inParty: true,
    });

    const benchEpic = summary.tiers.find(tier => tier.rarity === 'epic')!.heroes.find(hero => hero.id === 'hk2')!;
    expect(benchEpic).toMatchObject({
      id: 'hk2',
      owned: true,
      level: 9,
      evolve: 1,
      stones: 2,
      inParty: false,
    });

    const missingHero = summary.tiers.flatMap(tier => tier.heroes).find(hero => !hero.owned)!;
    expect(missingHero).toMatchObject({ owned: false, level: 0, evolve: 0, stones: 0, inParty: false });
  });

  it('reports remainingUnowned === 0 on Normal when all non-Legendary heroes are owned even if Legendaries are missing', () => {
    const state = createState(19, { starterGear: false });
    const nonLegendaries = CONFIG.heroes.filter(hero => hero.rarity !== 'legendary');
    state.roster = nonLegendaries.map(hero => ({
      id: hero.id,
      level: 5,
      xp: 0,
      evolve: 0,
      stones: 0,
      equipment: blankEquipment(),
      runes: emptyRunes(),
    }));

    const normal = recruitPoolSummary(state, 'normal');
    expect(normal.ownedCount).toBe(nonLegendaries.length);
    expect(normal.totalCount).toBe(nonLegendaries.length);
    expect(normal.remainingUnowned).toBe(0);

    const elite = recruitPoolSummary(state, 'elite');
    const legendaryCount = CONFIG.heroes.filter(hero => hero.rarity === 'legendary').length;
    expect(elite.remainingUnowned).toBe(legendaryCount);
  });

  it('includes all 4 rarities and all 18 heroes on Elite matching ticketRates.elite', () => {
    const state = createState(3, { starterGear: false });
    const summary = recruitPoolSummary(state, 'elite');

    expect(summary.ticket).toBe('elite');
    expect(summary.tiers.map(tier => tier.rarity)).toEqual(['legendary', 'epic', 'rare', 'common']);
    expect(summary.totalCount).toBe(CONFIG.heroes.length);
    expect(summary.totalCount).toBe(18);
    expect(summary.ownedCount).toBe(state.roster.length);
    expect(summary.remainingUnowned).toBe(CONFIG.heroes.length - state.roster.length);
    for (const tier of summary.tiers) {
      expect(tier.rate).toBe(ticketRates.elite[tier.rarity]);
    }
  });
});

describe('Shard Altar helpers', () => {
  it('returns exact owned inventory counts for every altar offer type', () => {
    const { state, authority } = snapshotFrom(5);
    state.materials.rations = { basic: 14, fine: 7, rich: 3 };
    state.materials.tomes = 4;
    state.tickets = 9;

    const snap = authority.snapshot();
    expect(altarOfferOwnedCount(snap, 'rationBasic')).toBe(14);
    expect(altarOfferOwnedCount(snap, 'rationFine')).toBe(7);
    expect(altarOfferOwnedCount(snap, 'tome')).toBe(4);
    expect(altarOfferOwnedCount(snap, 'ticket')).toBe(9);
  });

  it('detects affordability only when stock > 0 and both shards and gold meet an offer price', () => {
    const { state, authority } = snapshotFrom(13, 2);
    const snap = authority.snapshot();
    const cheapest = [...snap.altar.offers].sort((a, b) => a.shards - b.shards || a.gold - b.gold)[0]!;

    // Affordable when matching exact shards and gold of cheapest in-stock offer.
    state.shards = cheapest.shards;
    state.gold = cheapest.gold;
    expect(hasAffordableAltarOffer(authority.snapshot())).toBe(true);

    // 1 gold short → false.
    state.gold = cheapest.gold - 1;
    expect(hasAffordableAltarOffer(authority.snapshot())).toBe(false);

    // 1 shard short → false.
    state.gold = cheapest.gold;
    state.shards = cheapest.shards - 1;
    expect(hasAffordableAltarOffer(authority.snapshot())).toBe(false);

    // All offers affordable by currency, but sold out → false.
    state.shards = 9999;
    state.gold = 999_999;
    const soldOut = authority.snapshot();
    soldOut.altar.offers = soldOut.altar.offers.map(offer => ({ ...offer, stock: 0 }));
    expect(hasAffordableAltarOffer(soldOut)).toBe(false);
  });
});

describe('Summoning Reveal controls', () => {
  it('assigns unique index-based control IDs and non-overlapping stage rects for all 10 cards', () => {
    const ids = Array.from({ length: 10 }, (_, i) => revealCardControlId(i));
    expect(ids).toEqual([
      'reveal-card-0', 'reveal-card-1', 'reveal-card-2', 'reveal-card-3', 'reveal-card-4',
      'reveal-card-5', 'reveal-card-6', 'reveal-card-7', 'reveal-card-8', 'reveal-card-9',
    ]);
    expect(new Set(ids).size).toBe(10);

    const rects = Array.from({ length: 10 }, (_, i) => revealCardRect(i));
    for (let i = 0; i < rects.length; i++) {
      const a = rects[i]!;
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeGreaterThanOrEqual(56);
      expect(a.x + a.width).toBeLessThanOrEqual(REVEAL_STAGE.width);
      expect(a.y + a.height).toBeLessThanOrEqual(362);
      for (let j = i + 1; j < rects.length; j++) {
        const b = rects[j]!;
        const overlap = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
        expect(overlap).toBe(false);
      }
    }
  });

  it('positions View Hero cleanly left of Again x1 without overlapping', () => {
    expect(REVEAL_HERO_RECT.x).toBe(422);
    expect(REVEAL_HERO_RECT.x + REVEAL_HERO_RECT.width).toBeLessThan(562);
    expect(REVEAL_HERO_RECT.y + REVEAL_HERO_RECT.height).toBeLessThanOrEqual(REVEAL_STAGE.height);
  });
});
