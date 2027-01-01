import { describe, expect, it } from 'vitest';
import { CONFIG, heroConfig } from '../src/config';
import { createState } from '../src/core/game';
import { getPartyHeroDefinition } from '../src/core/party-definitions';
import { evolveStatusMagnitude, rankedActive, rankPotency } from '../src/core/skill-tomes';
import { applyHeroSupportStatuses } from '../src/core/status-effects';
import type { Unit } from '../src/core/model';
import {
  heroKitSummary,
  skillEffects,
  skillStatusChips,
  statusGlyphSvg,
} from '../src/management/skill-model';

const pct = (value: number) => `${Number((value * 100).toFixed(2))}%`;

function makeUnit(id: string, side: 'hero' | 'enemy', sourceId: string): Unit {
  return {
    id,
    side,
    sourceId,
    slot: 0,
    x: 0,
    range: 12,
    boss: false,
    hp: 1000,
    maxHp: 1000,
    atk: 100,
    def: 20,
    spd: 100,
    cooldown: 0,
    shield: 0,
    shieldUntilTick: 0,
    bornTick: 0,
    moving: false,
    attacks: 0,
    statuses: [],
  };
}

describe('skillEffects', () => {
  it('previews both parts of Blood Strike, Iron Wall, and Armor Break with Cooldown', () => {
    expect(skillEffects('fw', 0)).toEqual([
      { label: 'Hit · ATK', before: '120%', after: '132%' },
      { label: 'Heal · max HP', before: '8%', after: '8.8%' },
      { label: 'Cooldown', before: `${getPartyHeroDefinition('fw').active.cooldownTurns} turns`, after: null },
    ]);
    expect(skillEffects('mk2', 2)).toEqual([
      { label: 'Shield · max HP', before: '30%', after: '32.5%' },
      { label: 'Cooldown', before: `${getPartyHeroDefinition('mk2').active.cooldownTurns} turns`, after: null },
    ]);
    expect(skillEffects('ew3', 4)).toEqual([
      { label: 'Enemy ATK reduction', before: '28%', after: null },
      { label: 'Enemy DEF reduction', before: '56%', after: null },
      { label: 'Cooldown', before: `${getPartyHeroDefinition('ew3').active.cooldownTurns} turns`, after: null },
    ]);
  });

  it('applies exact E2 potency and E4 anchors for fw, mk2, and priest', () => {
    // fw: base hit 1.2, base heal 0.08, E4 healCoefficient +0.05
    expect(skillEffects('fw', 0, 2)).toEqual([
      { label: 'Hit · ATK', before: '144%', after: '158.4%', evolveBoost: 'E2' },
      { label: 'Heal · max HP', before: '9.6%', after: '10.56%', evolveBoost: 'E2' },
      { label: 'Cooldown', before: `${getPartyHeroDefinition('fw').active.cooldownTurns} turns`, after: null },
    ]);
    expect(skillEffects('fw', 0, 4)).toEqual([
      { label: 'Hit · ATK', before: '144%', after: '158.4%', evolveBoost: 'E2' },
      { label: 'Heal · max HP', before: '14.6%', after: '15.56%', evolveBoost: 'E2+E4' },
      { label: 'Cooldown', before: `${getPartyHeroDefinition('fw').active.cooldownTurns} turns`, after: null },
    ]);

    // mk2: base shield 0.25, rank 2 potency 1.2, E2 potency 1.2 -> 0.36; E4 shield +0.08 -> 0.44
    expect(skillEffects('mk2', 2, 2)).toEqual([
      { label: 'Shield · max HP', before: '36%', after: '39%', evolveBoost: 'E2' },
      { label: 'Cooldown', before: `${getPartyHeroDefinition('mk2').active.cooldownTurns} turns`, after: null },
    ]);
    expect(skillEffects('mk2', 2, 4)).toEqual([
      { label: 'Shield · max HP', before: '44%', after: '47%', evolveBoost: 'E2+E4' },
      { label: 'Cooldown', before: `${getPartyHeroDefinition('mk2').active.cooldownTurns} turns`, after: null },
    ]);

    // priest: base healCoefficient 1.8, E4 +0.25
    const priestE2 = skillEffects('priest', 1, 2);
    expect(priestE2[0]).toEqual({
      label: 'Heal · ATK',
      before: pct(1.8 * rankPotency(1, 2)),
      after: pct(1.8 * rankPotency(2, 2)),
      evolveBoost: 'E2',
    });
    const priestE4 = skillEffects('priest', 1, 4);
    expect(priestE4[0]).toEqual({
      label: 'Heal · ATK',
      before: pct(1.8 * rankPotency(1, 4) + heroConfig('priest').evolveE4.value),
      after: pct(1.8 * rankPotency(2, 4) + heroConfig('priest').evolveE4.value),
      evolveBoost: 'E2+E4',
    });
  });

  it('tracks mh2 E4 cooldown reduction and mw3 E4 extra splash target', () => {
    const mh2BaseCd = getPartyHeroDefinition('mh2').active.cooldownTurns;
    expect(mh2BaseCd).toBe(2);
    for (const evolve of [0, 1, 2, 3]) {
      const mh2Cd = skillEffects('mh2', 0, evolve).find(row => row.label === 'Cooldown');
      expect(mh2Cd).toEqual({ label: 'Cooldown', before: '2 turns', after: null });

      const mw3Splash = skillEffects('mw3', 0, evolve).find(row => row.label === 'Splash targets');
      expect(mw3Splash).toEqual({ label: 'Splash targets', before: '1 foe', after: null });
      expect(heroKitSummary('mw3', 0, evolve).signature.description).toContain('one nearby foe');
    }

    const mh2CdE4 = skillEffects('mh2', 0, 4).find(row => row.label === 'Cooldown');
    expect(mh2CdE4).toEqual({ label: 'Cooldown', before: '1 turn', after: null, evolveBoost: 'E4' });

    const mw3SplashE4 = skillEffects('mw3', 2, 4).find(row => row.label === 'Splash targets');
    expect(mw3SplashE4).toEqual({ label: 'Splash targets', before: '2 foes', after: null, evolveBoost: 'E4' });
    expect(heroKitSummary('mw3', 2, 4).signature.description).toContain('2 nearby foes');
  });
});

describe('combat parity without E4 double-counting', () => {
  it('matches applyHeroSupportStatuses magnitudes for mk1, ew1, and ew3 across E0, E2, E4 and ranks 0 & 4', () => {
    const cases: Array<{ heroId: string; statusId: 'atkUp' | 'atkDown' | 'defDown'; effectLabel: string }> = [
      { heroId: 'mk1', statusId: 'atkUp', effectLabel: 'Ally ATK bonus' },
      { heroId: 'ew1', statusId: 'atkDown', effectLabel: 'Enemy ATK reduction' },
      { heroId: 'ew1', statusId: 'defDown', effectLabel: 'Enemy DEF reduction' },
      { heroId: 'ew3', statusId: 'atkDown', effectLabel: 'Enemy ATK reduction' },
      { heroId: 'ew3', statusId: 'defDown', effectLabel: 'Enemy DEF reduction' },
    ];

    for (const { heroId, statusId, effectLabel } of cases) {
      for (const rank of [0, 4]) {
        for (const evolve of [0, 2, 4]) {
          const state = createState(1);
          const source = makeUnit('hero-0', 'hero', heroId);
          const target = makeUnit(
            statusId === 'atkUp' ? 'hero-1' : 'enemy-0',
            statusId === 'atkUp' ? 'hero' : 'enemy',
            statusId === 'atkUp' ? 'mw1' : 'grunt',
          );
          const ability = rankedActive(heroId, rank, evolve);
          applyHeroSupportStatuses(state, source, target, ability.id, 10, {
            potency: rankPotency(rank, evolve),
            magnitudeBonus: evolveStatusMagnitude(heroId, evolve),
          });
          const combatStatus = target.statuses?.find(s => s.id === statusId);
          expect(combatStatus, `${heroId} r${rank} E${evolve} ${statusId}`).toBeDefined();

          const effectRow = skillEffects(heroId, rank, evolve).find(row => row.label === effectLabel);
          expect(effectRow?.before).toBe(pct(combatStatus!.magnitude));

          const chip = skillStatusChips(heroId, rank, evolve).find(c => c.id === statusId);
          expect(chip).toBeDefined();
          expect(chip!.magnitude).toBeCloseTo(combatStatus!.magnitude, 10);
          expect(chip!.label).toContain(pct(combatStatus!.magnitude));
        }
      }
    }
  });
});

describe('skillStatusChips and statusGlyphSvg', () => {
  it('keeps non-scaling statuses constant across rank 0..4 and E0..E4 while scaling shields accurately', () => {
    const fixedChecks: Array<{ heroId: string; id: string; label: string }> = [
      { heroId: 'mk1', id: 'spdUp', label: 'SPD Up 30%' },
      { heroId: 'priest', id: 'dmgReduction', label: 'Guard 10%' },
      { heroId: 'priest', id: 'cleanse', label: 'Cleanse' },
      { heroId: 'hk1', id: 'hot', label: 'Regen 5%' },
      { heroId: 'mw1', id: 'dot', label: 'Bleed 4%' },
      { heroId: 'mw3', id: 'stun', label: 'Stun 1t' },
      { heroId: 'hu1', id: 'spdDown', label: 'SPD Down 30%' },
      { heroId: 'hu2', id: 'spdDown', label: 'SPD Down 30%' },
    ];

    for (const { heroId, id, label } of fixedChecks) {
      const baseChip = skillStatusChips(heroId, 0, 0).find(c => c.id === id);
      const maxChip = skillStatusChips(heroId, 4, 4).find(c => c.id === id);
      expect(baseChip?.label, `${heroId}:${id} E0`).toBe(label);
      expect(maxChip?.label, `${heroId}:${id} E4`).toBe(label);
      expect(baseChip?.scales).toBe(false);
      expect(maxChip?.scales).toBe(false);
    }

    // Shield chip scales with Tomes, E2, and E4
    const mw2E0 = skillStatusChips('mw2', 0, 0).find(c => c.id === 'shield');
    const mw2E4 = skillStatusChips('mw2', 4, 4).find(c => c.id === 'shield');
    expect(mw2E0?.label).toBe('Shield 15%');
    expect(mw2E4?.label).toBe(`Shield ${pct(rankedActive('mw2', 4, 4).shieldFraction!)}`);
    expect(mw2E4?.scales).toBe(true);
  });

  it('produces crisp 2x inline SVG markup for every status glyph used by hero kits', () => {
    const usedIds = new Set(CONFIG.heroes.flatMap(h => skillStatusChips(h.id, 0, 0).map(c => c.id)));
    expect(usedIds.size).toBeGreaterThanOrEqual(9);
    for (const id of usedIds) {
      const svg = statusGlyphSvg(id);
      expect(svg).toContain('width="18" height="18"');
      expect(svg).toContain('viewBox="0 0 9 9"');
      expect(svg).toContain('shape-rendering="crispEdges"');
      expect(svg).toContain('<rect x="0" y="0" width="9" height="9"');
    }
  });
});

describe('heroKitSummary integrity across all 18 heroes', () => {
  it('returns truthful, non-empty kit copy with no Retired placeholder for every hero', () => {
    expect(CONFIG.heroes).toHaveLength(18);
    for (const hero of CONFIG.heroes) {
      const kit = heroKitSummary(hero.id, 0, 0);
      const strings = [
        kit.signature.name,
        kit.signature.description,
        kit.basic.name,
        kit.basic.summary,
        kit.passive.name,
        kit.passive.summary,
        kit.strength,
        kit.weakness,
        ...kit.milestones.map(m => m.text),
      ];
      for (const text of strings) {
        expect(text.trim().length, `${hero.id} empty string`).toBeGreaterThan(0);
        expect(text, `${hero.id} placeholder`).not.toContain('Retired');
        expect(text, `${hero.id} undefined`).not.toContain('undefined');
        expect(text, `${hero.id} NaN`).not.toContain('NaN');
      }
    }

    for (const guardianId of ['mw2', 'hk2', 'mk2']) {
      const kit = heroKitSummary(guardianId, 0, 0);
      expect(kit.passive.name).toBe('Frontline Guard');
      expect(kit.passive.summary).toBe('Draws enemy attacks to the frontline while alive.');
    }
  });
});
