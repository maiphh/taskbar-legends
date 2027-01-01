import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { createState } from '../src/core/game';
import { addRune } from '../src/core/runes';
import { ManagementAuthority } from '../src/management/authority';
import { progressionActionCue } from '../src/management/progression-view';

const req = (revision: number, requestId: string, action: unknown) => ({
  clientId: 'cue-test',
  requestId,
  expectedRevision: revision,
  action,
});

describe('progression and enhancement audio cue mapping', () => {
  it('maps gear upgrade success to drop_pop and failure to ui_click', () => {
    const state = createState(101);
    state.gold = 5_000_000;
    const item = state.inventory[0]!;
    const authority = new ManagementAuthority(state);

    // +0 -> +1 is 100% success
    const beforeSuccess = authority.snapshot();
    const ok = authority.execute(req(beforeSuccess.revision, 'g-ok', { type: 'upgrade', gearId: item.id }));
    expect(ok.accepted).toBe(true);
    expect(ok.snapshot.lastEnhance?.success).toBe(true);
    expect(progressionActionCue({ type: 'upgrade', gearId: item.id }, beforeSuccess, ok.snapshot)).toBe('drop_pop');

    // Push to +14 and enhance until a failure occurs (low success rate)
    const highState = createState(102);
    highState.gold = 50_000_000;
    const highItem = highState.inventory[0]!;
    highItem.level = 14;
    const highAuth = new ManagementAuthority(highState);
    let sawFail = false;
    for (let i = 0; i < 30; i++) {
      const before = highAuth.snapshot();
      const targetItem = before.inventory.find(g => g.id === highItem.id)!;
      if (targetItem.level >= 15) {
        highAuth.getState().inventory.find(g => g.id === highItem.id)!.level = 14;
        continue;
      }
      const res = highAuth.execute(req(before.revision, `g-try-${i}`, { type: 'upgrade', gearId: highItem.id }));
      if (res.accepted && res.snapshot.lastEnhance?.success === false) {
        expect(progressionActionCue({ type: 'upgrade', gearId: highItem.id }, before, res.snapshot)).toBe('ui_click');
        sawFail = true;
        break;
      }
    }
    expect(sawFail).toBe(true);
  });

  it('maps rune enhance success to drop_pop and failure to ui_click', () => {
    const state = createState(103);
    state.highestCleared = CONFIG.runes.unlockStage;
    state.progress = { kind: 'PUSHING', stage: CONFIG.runes.unlockStage + 1 };
    state.gold = 50_000_000;
    const rune = addRune(state, 10);
    const authority = new ManagementAuthority(state);

    const beforeOk = authority.snapshot();
    const ok = authority.execute(req(beforeOk.revision, 'r-ok', { type: 'enhanceRune', runeId: rune.id }));
    expect(ok.accepted).toBe(true);
    expect(ok.snapshot.lastRuneEnhance?.success).toBe(true);
    expect(progressionActionCue({ type: 'enhanceRune', runeId: rune.id }, beforeOk, ok.snapshot)).toBe('drop_pop');

    // Push rune to +14 and roll until a deterministic failure
    authority.getState().runes.find(r => r.id === rune.id)!.level = 14;
    let sawFail = false;
    for (let i = 0; i < 30; i++) {
      const before = authority.snapshot();
      if (before.runes.find(r => r.id === rune.id)!.level >= 15) {
        authority.getState().runes.find(r => r.id === rune.id)!.level = 14;
        continue;
      }
      const res = authority.execute(req(before.revision, `r-try-${i}`, { type: 'enhanceRune', runeId: rune.id }));
      if (res.accepted && res.snapshot.lastRuneEnhance?.success === false) {
        expect(progressionActionCue({ type: 'enhanceRune', runeId: rune.id }, before, res.snapshot)).toBe('ui_click');
        sawFail = true;
        break;
      }
    }
    expect(sawFail).toBe(true);
  });

  it('maps ration level-up to coin_pickup_1 and XP-only ration feed to ui_click', () => {
    const state = createState(104);
    const hero = state.roster[0]!;
    hero.level = 1;
    hero.xp = 0;
    state.materials.rations = { basic: 5, fine: 0, rich: 0 };
    const authority = new ManagementAuthority(state);

    // Level-up feed
    const beforeLv = authority.snapshot();
    const lvAction = { type: 'feedRations' as const, heroId: hero.id, mode: 'next' as const };
    const afterLv = authority.execute(req(beforeLv.revision, 'feed-lv', lvAction));
    expect(afterLv.accepted).toBe(true);
    expect(afterLv.snapshot.roster.find(h => h.id === hero.id)!.level).toBeGreaterThan(1);
    expect(progressionActionCue(lvAction, beforeLv, afterLv.snapshot)).toBe('coin_pickup_1');

    // XP-only feed (high level where 1 basic ration does not complete a level)
    authority.getState().roster.find(h => h.id === hero.id)!.level = 35;
    authority.getState().roster.find(h => h.id === hero.id)!.xp = 0;
    authority.getState().materials.rations = { basic: 1, fine: 0, rich: 0 };
    const beforeXp = authority.snapshot();
    const xpAction = { type: 'feedRations' as const, heroId: hero.id, mode: 'one' as const, size: 'basic' as const };
    const afterXp = authority.execute(req(beforeXp.revision, 'feed-xp', xpAction));
    expect(afterXp.accepted).toBe(true);
    expect(afterXp.snapshot.roster.find(h => h.id === hero.id)!.level).toBe(35);
    expect(progressionActionCue(xpAction, beforeXp, afterXp.snapshot)).toBe('ui_click');
  });

  it('maps evolveHero and rankSkill to gacha_reveal_rare and claimQuest to coin_pickup_2', () => {
    const state = createState(105);
    const hero = state.roster[0]!;
    hero.stones = 1;
    state.gold = 500_000;
    state.materials.tomes = 2;
    state.stats.clears = 1;
    state.quests.step = 1;
    const authority = new ManagementAuthority(state);

    // Evolve
    const beforeEvo = authority.snapshot();
    const evoAction = { type: 'evolveHero' as const, heroId: hero.id, rank: 1 };
    const afterEvo = authority.execute(req(beforeEvo.revision, 'evo', evoAction));
    expect(afterEvo.accepted).toBe(true);
    expect(progressionActionCue(evoAction, beforeEvo, afterEvo.snapshot)).toBe('gacha_reveal_rare');

    // Rank skill
    const beforeSkill = authority.snapshot();
    const skillAction = { type: 'rankSkill' as const, heroId: hero.id, rank: 1 };
    const afterSkill = authority.execute(req(beforeSkill.revision, 'skill', skillAction));
    expect(afterSkill.accepted).toBe(true);
    expect(progressionActionCue(skillAction, beforeSkill, afterSkill.snapshot)).toBe('gacha_reveal_rare');

    // Claim quest
    const beforeQuest = authority.snapshot();
    const claimAction = { type: 'claimQuest' as const, id: 'battle', day: beforeQuest.quests.day };
    const afterQuest = authority.execute(req(beforeQuest.revision, 'claim', claimAction));
    expect(afterQuest.accepted).toBe(true);
    expect(progressionActionCue(claimAction, beforeQuest, afterQuest.snapshot)).toBe('coin_pickup_2');
  });

  it('maps autoEnhance and autoEnhanceRune to drop_pop when successes > 0 and ui_click when successes === 0', () => {
    const state = createState(106);
    state.highestCleared = CONFIG.runes.unlockStage;
    state.progress = { kind: 'PUSHING', stage: CONFIG.runes.unlockStage + 1 };
    state.gold = 500_000;
    const item = state.inventory[0]!;
    const rune = addRune(state, 10);
    const authority = new ManagementAuthority(state);

    const b1 = authority.snapshot();
    const a1 = authority.execute(req(b1.revision, 'auto-g', { type: 'autoEnhance', gearId: item.id, target: 3 }));
    expect(a1.accepted).toBe(true);
    expect(a1.snapshot.lastAutoEnhance?.successes).toBeGreaterThan(0);
    expect(progressionActionCue({ type: 'autoEnhance', gearId: item.id, target: 3 }, b1, a1.snapshot)).toBe('drop_pop');

    const zeroGearSnap = { ...a1.snapshot, lastAutoEnhance: { ...a1.snapshot.lastAutoEnhance!, successes: 0 } };
    expect(progressionActionCue({ type: 'autoEnhance', gearId: item.id, target: 3 }, b1, zeroGearSnap)).toBe('ui_click');

    const b2 = authority.snapshot();
    const a2 = authority.execute(req(b2.revision, 'auto-r', { type: 'autoEnhanceRune', runeId: rune.id, target: 3 }));
    expect(a2.accepted).toBe(true);
    expect(a2.snapshot.lastRuneAutoEnhance?.successes).toBeGreaterThan(0);
    expect(progressionActionCue({ type: 'autoEnhanceRune', runeId: rune.id, target: 3 }, b2, a2.snapshot)).toBe('drop_pop');

    const zeroRuneSnap = { ...a2.snapshot, lastRuneAutoEnhance: { ...a2.snapshot.lastRuneAutoEnhance!, successes: 0 } };
    expect(progressionActionCue({ type: 'autoEnhanceRune', runeId: rune.id, target: 3 }, b2, zeroRuneSnap)).toBe('ui_click');
  });
});
