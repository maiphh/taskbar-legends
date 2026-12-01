import { afterEach, expect, it } from 'vitest';
import { CONFIG, setV14Rules } from '../src/config';
import { pull, ticketRates } from '../src/core/economy';
import { createState } from '../src/core/game';
import { decodeSave, makeSave } from '../src/core/save';

afterEach(() => setV14Rules([]));

it('distributes Normal weight proportionally and rolls each pool at its published base odds', () => {
  for (const rarity of ['common', 'rare', 'epic'] as const)
    expect(ticketRates.normal[rarity]).toBeCloseTo(CONFIG.gacha.rates[rarity] / 0.96);
  for (const ticket of ['normal', 'elite'] as const) {
    const s = createState(42), counts = { common: 0, rare: 0, epic: 0, legendary: 0 };
    s.tickets = s.eliteTickets = 20000;
    for (let i = 0; i < 20000; i++) {
      pull(s, ticket);
      const event = s.events.at(-1)!.data;
      if (event.type !== 'pull') throw Error('Missing receipt');
      counts[event.rarity]++;
    }
    for (const rarity of Object.keys(counts) as (keyof typeof counts)[])
      expect(Math.abs(counts[rarity] / 20000 - ticketRates[ticket][rarity])).toBeLessThan(0.012);
    if (ticket === 'normal') expect(counts.legendary).toBe(0);
  }
});

it('saves the Elite stream and forces the tenth when the first nine missed, even with pity rules off', () => {
  let foundForced = false;
  for (let seed = 1; seed <= 40; seed++) {
    const s = createState(seed), campaign = s.rng;
    s.eliteTickets = 10;
    for (let i = 0; i < 9; i++) pull(s, 'elite');
    if (!s.elite.foundLegendary) foundForced = true;
    const restored = decodeSave(JSON.parse(makeSave(s, 100))).state;
    pull(s, 'elite'); pull(restored, 'elite');
    expect(restored).toEqual(s);
    expect(s.elite.foundLegendary).toBe(true);
    expect(s.elite.pulls).toBe(10);
    expect(s.rng).toBe(campaign);
    expect(s.tickets).toBe(CONFIG.rewards.startingTickets);
  }
  expect(foundForced).toBe(true);
});

it('caps Normal on overlapping Epic, new-hero and inherited Legendary pity', () => {
  setV14Rules(['recruitPity']);
  const s = createState(1);
  for (const hero of CONFIG.heroes.filter(h => h.rarity !== 'legendary' && !s.roster.some(r => r.id === h.id)))
    s.roster.push({ ...s.roster[0]!, id: hero.id });
  s.pity = 29; s.pityLegendary = 59; s.pityNewHero = 19;
  pull(s);
  expect(s.events.at(-1)?.data).toMatchObject({ rarity: 'epic' });
  expect(s.pityLegendary).toBe(59);
  s.eliteTickets = 1; pull(s, 'elite');
  expect(s.events.at(-1)?.data).toMatchObject({ rarity: 'legendary' });
});
