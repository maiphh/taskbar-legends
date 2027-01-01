import { describe, expect, it } from 'vitest';
import { createAudio, eventCues } from '../src/audio';
import { CONFIG, ticksForSeconds } from '../src/config';
import { createState } from '../src/core/game';
import { cloneState, type GameEvent } from '../src/core/model';
import { guideSteps } from '../src/core/quests';
import { runeIcon, runeId } from '../src/core/runes';
import {
  createLiveAlertBaseline,
  detectLiveAlerts,
  extractLevelUpCallouts,
  layoutLevelUpCallout,
  LEVEL_UP_CALLOUT_TICKS,
} from '../src/live-progression';

function makeEvent(seq: number, tick: number, data: GameEvent['data']): GameEvent {
  return { seq, tick, data };
}

describe('extractLevelUpCallouts', () => {
  it('maps xp level changes through unit.sourceId and silently skips benched heroes', () => {
    const state = createState(1);
    const front = state.party[0]!;
    const benched = CONFIG.heroes.find(hero => !state.partyIds.includes(hero.id))!;
    const events: GameEvent[] = [
      makeEvent(10, 40, {
        type: 'xp',
        amount: 250,
        heroIds: [front.sourceId, benched.id],
        levels: [
          { id: front.sourceId, levelBefore: 1, levelAfter: 2 },
          { id: benched.id, levelBefore: 1, levelAfter: 2 },
        ],
      }),
    ];

    const callouts = extractLevelUpCallouts(events, 9, state.party, 42);
    expect(callouts).toEqual([
      {
        unitId: front.id,
        sourceId: front.sourceId,
        levelBefore: 1,
        levelAfter: 2,
        tick: 40,
        seq: 10,
      },
    ]);
  });

  it('handles simultaneous 3-hero level-ups and multi-level jumps', () => {
    const state = createState(2);
    const [a, b, c] = state.party;
    const events: GameEvent[] = [
      makeEvent(15, 100, {
        type: 'xp',
        amount: 5000,
        heroIds: [a!.sourceId, b!.sourceId, c!.sourceId],
        levels: [
          { id: a!.sourceId, levelBefore: 1, levelAfter: 4 },
          { id: b!.sourceId, levelBefore: 2, levelAfter: 3 },
          { id: c!.sourceId, levelBefore: 5, levelAfter: 7 },
        ],
      }),
    ];

    const callouts = extractLevelUpCallouts(events, 14, state.party, 100);
    expect(callouts).toHaveLength(3);
    expect(callouts.map(entry => [entry.unitId, entry.levelBefore, entry.levelAfter])).toEqual([
      [a!.id, 1, 4],
      [b!.id, 2, 3],
      [c!.id, 5, 7],
    ]);
  });

  it('ignores stale events (seq <= afterSeq or age >= 8 ticks) and xp events without levels', () => {
    const state = createState(3);
    const hero = state.party[0]!;
    const events: GameEvent[] = [
      makeEvent(5, 50, { type: 'xp', amount: 100, heroIds: [hero.sourceId], levels: [{ id: hero.sourceId, levelBefore: 1, levelAfter: 2 }] }),
      makeEvent(6, 42, { type: 'xp', amount: 100, heroIds: [hero.sourceId], levels: [{ id: hero.sourceId, levelBefore: 2, levelAfter: 3 }] }),
      makeEvent(7, 49, { type: 'xp', amount: 50, heroIds: [hero.sourceId] }),
      makeEvent(8, 49, { type: 'xp', amount: 50, heroIds: [hero.sourceId], levels: [] }),
    ];

    expect(extractLevelUpCallouts(events, 5, state.party, 50)).toEqual([]);
    // Boundary: age 7 is still fresh; age 8 is stale.
    const fresh = [makeEvent(9, 43, { type: 'xp', amount: 100, heroIds: [hero.sourceId], levels: [{ id: hero.sourceId, levelBefore: 2, levelAfter: 3 }] })];
    expect(extractLevelUpCallouts(fresh, 5, state.party, 50)).toHaveLength(1);
    expect(extractLevelUpCallouts(fresh, 5, state.party, 51)).toEqual([]);
  });
});

describe('layoutLevelUpCallout', () => {
  const callout = { unitId: 'hero-mw2', sourceId: 'mw2', levelAfter: 5 };
  const field = { x: 0, width: 640, minY: 36, maxY: 78 };

  it('rises smoothly and fades out past ticksForSeconds(1.1); holds static under reducedMotion', () => {
    expect(LEVEL_UP_CALLOUT_TICKS).toBe(ticksForSeconds(1.1));
    const anchor = { x: 180, headTop: 84 };

    const start = layoutLevelUpCallout(callout, anchor, field, 0, false, 40);
    const mid = layoutLevelUpCallout(callout, anchor, field, 10, false, 40);
    const late = layoutLevelUpCallout(callout, anchor, field, 20, false, 40);
    const expired = layoutLevelUpCallout(callout, anchor, field, LEVEL_UP_CALLOUT_TICKS, false, 40);

    expect(start.label).toBe('LV 5!');
    expect(start.visible).toBe(true);
    expect(start.alpha).toBe(1);
    expect(mid.rise).toBeGreaterThan(start.rise);
    expect(mid.y).toBeLessThan(start.y);
    expect(late.alpha).toBeLessThan(start.alpha);
    expect(late.alpha).toBeGreaterThan(0);
    expect(expired.visible).toBe(false);
    expect(expired.alpha).toBe(0);

    const reducedStart = layoutLevelUpCallout(callout, anchor, field, 0, true, 40);
    const reducedMid = layoutLevelUpCallout(callout, anchor, field, 12, true, 40);
    expect(reducedStart.rise).toBe(0);
    expect(reducedMid.rise).toBe(0);
    expect(reducedMid.y).toBe(reducedStart.y);
  });

  it('clamps x and y strictly inside narrow lane bounds and edge slots', () => {
    const narrowField = { x: 12, width: 220, minY: 36, maxY: 78 };
    const leftEdge = layoutLevelUpCallout(callout, { x: 2, headTop: 20 }, narrowField, 6, false, 48);
    expect(leftEdge.x).toBe(narrowField.x + 4);
    expect(leftEdge.y).toBe(narrowField.minY);

    const rightEdge = layoutLevelUpCallout(callout, { x: 999, headTop: 140 }, narrowField, 0, false, 48);
    expect(rightEdge.x + rightEdge.width).toBeLessThanOrEqual(narrowField.x + narrowField.width - 4);
    expect(rightEdge.y + rightEdge.size).toBeLessThanOrEqual(narrowField.maxY);
    expect(rightEdge.y).toBeGreaterThanOrEqual(narrowField.minY);
  });
});

describe('detectLiveAlerts', () => {
  it('returns no alerts on baseline initialization or state replacement, even past stage 1-10 and 2-10', () => {
    const lateSave = createState(10);
    lateSave.highestCleared = CONFIG.halls.hexes.unlockStage;
    const init = detectLiveAlerts(null, lateSave, lateSave.events, { managementOpen: false });
    expect(init.unlockAlerts).toEqual([]);
    expect(init.liveToast).toBeNull();

    const replaced = cloneState(lateSave);
    replaced.highestCleared = CONFIG.halls.hexes.unlockStage;
    replaced.tickets += 5;
    const afterReplace = detectLiveAlerts(init.baseline, replaced, replaced.events, { managementOpen: false });
    expect(afterReplace.unlockAlerts).toEqual([]);
    expect(afterReplace.liveToast).toBeNull();
  });

  it('emits 1-10 and 2-10 unlock alerts exactly once on first threshold crossing', () => {
    const state = createState(11);
    state.highestCleared = CONFIG.runes.unlockStage - 1;
    let baseline = createLiveAlertBaseline(state);

    // Cross 1-10
    state.highestCleared = CONFIG.runes.unlockStage;
    const firstUnlock = detectLiveAlerts(baseline, state, state.events, { managementOpen: false });
    baseline = firstUnlock.baseline;
    expect(firstUnlock.unlockAlerts).toHaveLength(1);
    expect(firstUnlock.unlockAlerts[0]).toMatchObject({
      heading: 'Unlocked: Runes & Hall of Embers',
      jump: { kind: 'runes' },
    });

    // Repeat tick at 1-10: no duplicate alert
    const repeat = detectLiveAlerts(baseline, state, state.events, { managementOpen: false });
    baseline = repeat.baseline;
    expect(repeat.unlockAlerts).toEqual([]);

    // Cross 2-10
    state.highestCleared = CONFIG.halls.hexes.unlockStage;
    const secondUnlock = detectLiveAlerts(baseline, state, state.events, { managementOpen: false });
    expect(secondUnlock.unlockAlerts).toHaveLength(1);
    expect(secondUnlock.unlockAlerts[0]).toMatchObject({
      heading: 'Unlocked: Hall of Hexes',
      jump: { kind: 'hexes' },
    });
  });

  it('emits Epic and Legendary rune drops, ignores Common/Rare runes and runeSalvage overflow', () => {
    const state = createState(12);
    state.highestCleared = CONFIG.runes.unlockStage;
    let baseline = createLiveAlertBaseline(state);

    const commonId = runeId(state.seed, 1);
    const rareId = runeId(state.seed, 2);
    const overflowId = runeId(state.seed, 3);
    const epicId = runeId(state.seed, 4);
    const legId = runeId(state.seed, 5);

    const ignoredEvents: GameEvent[] = [
      makeEvent(state.eventSeq + 1, state.tick, { type: 'rune', runeId: commonId, slot: 1, rarity: 'common' }),
      makeEvent(state.eventSeq + 2, state.tick, { type: 'rune', runeId: rareId, slot: 2, rarity: 'rare' }),
      makeEvent(state.eventSeq + 3, state.tick, { type: 'runeSalvage', runeId: overflowId, gold: 40, reason: 'overflow' }),
    ];
    state.eventSeq += 3;
    const ignored = detectLiveAlerts(baseline, state, ignoredEvents, { managementOpen: false });
    baseline = ignored.baseline;
    expect(ignored.liveToast).toBeNull();

    const epicRune = {
      id: epicId,
      set: 'swift' as const,
      slot: 3 as const,
      rarity: 'epic' as const,
      level: 0,
      main: { stat: 'hp' as const, value: 40 },
      subs: [],
      locked: false,
      dropStage: 10,
      spent: 0,
    };
    state.runes.push(epicRune);
    const highRarityEvents: GameEvent[] = [
      makeEvent(state.eventSeq + 1, state.tick, { type: 'rune', runeId: epicId, slot: 3, rarity: 'epic' }),
      makeEvent(state.eventSeq + 2, state.tick, { type: 'rune', runeId: legId, slot: 6, rarity: 'legendary' }),
    ];
    state.eventSeq += 2;

    const detected = detectLiveAlerts(baseline, state, highRarityEvents, { managementOpen: false });
    expect(detected.liveToast).toEqual({
      heading: 'Found',
      lines: [
        { iconPath: runeIcon(epicRune), text: 'Epic Rune · Slot 3' },
        { iconPath: 'ui/icon-stone.png', text: 'Legendary Rune · Slot 6' },
      ],
    });
  });

  it('emits Summon Ticket and Ration battle alerts only when Management is closed and gold did not decrease', () => {
    const state = createState(13);
    state.gold = 100;
    let baseline = createLiveAlertBaseline(state);

    // Live battle ticket + ration gain
    state.tickets += 2;
    state.eliteTickets += 1;
    state.materials.rations.basic += 1;
    const battleGain = detectLiveAlerts(baseline, state, state.events, { managementOpen: false });
    baseline = battleGain.baseline;
    expect(battleGain.liveToast).toEqual({
      heading: 'Found',
      lines: [
        { iconPath: 'ui/icon-ticket.png', text: '+2 Normal tickets' },
        { iconPath: 'ui/icon-ticket.png', text: '+1 Elite ticket' },
        { iconPath: 'ui/icon-ration-basic.png', text: '+1 Basic Ration' },
      ],
    });

    // Suppressed while Management is open (e.g., Quest Claim / Shard Altar purchase)
    state.tickets += 3;
    state.materials.rations.fine += 2;
    const whileOpen = detectLiveAlerts(baseline, state, state.events, { managementOpen: true });
    baseline = whileOpen.baseline;
    expect(whileOpen.liveToast).toBeNull();

    // Suppressed when gold decreased (shop purchase)
    state.gold = Math.max(0, state.gold - 10);
    state.materials.rations.rich += 1;
    const spentGold = detectLiveAlerts(baseline, state, state.events, { managementOpen: false });
    expect(spentGold.liveToast).toBeNull();
  });

  it('preserves walkthrough step completion alerts', () => {
    const state = createState(14);
    state.quests.step = 0;
    const baseline = createLiveAlertBaseline(state);
    state.quests.step = 1;

    const result = detectLiveAlerts(baseline, state, state.events, { managementOpen: false });
    expect(result.liveToast?.heading).toBe(`Step 1/${guideSteps.length} done · claim in Quests`);
    expect(result.liveToast?.lines.length).toBeGreaterThan(0);
  });
});

describe('level-up and high-rarity rune audio cues', () => {
  it('emits a single level_up cue for xp with 1 or 3 level changes and drop_pop only for Epic/Legendary runes', () => {
    const oneLevel = makeEvent(1, 10, {
      type: 'xp',
      amount: 100,
      heroIds: ['mw2'],
      levels: [{ id: 'mw2', levelBefore: 1, levelAfter: 2 }],
    });
    const threeLevels = makeEvent(2, 10, {
      type: 'xp',
      amount: 100,
      heroIds: ['mw2', 'hu1', 'priest'],
      levels: [
        { id: 'mw2', levelBefore: 1, levelAfter: 2 },
        { id: 'hu1', levelBefore: 1, levelAfter: 2 },
        { id: 'priest', levelBefore: 1, levelAfter: 2 },
      ],
    });
    const noLevels = makeEvent(3, 10, { type: 'xp', amount: 100, heroIds: ['mw2'] });
    const commonRune = makeEvent(4, 10, { type: 'rune', runeId: runeId(1, 1), slot: 1, rarity: 'common' });
    const rareRune = makeEvent(5, 10, { type: 'rune', runeId: runeId(1, 2), slot: 2, rarity: 'rare' });
    const epicRune = makeEvent(6, 10, { type: 'rune', runeId: runeId(1, 3), slot: 3, rarity: 'epic' });
    const legendaryRune = makeEvent(7, 10, { type: 'rune', runeId: runeId(1, 4), slot: 4, rarity: 'legendary' });

    expect(eventCues(oneLevel)).toEqual(['level_up']);
    expect(eventCues(threeLevels)).toEqual(['level_up']);
    expect(eventCues(noLevels)).toEqual([]);
    expect(eventCues(commonRune)).toEqual([]);
    expect(eventCues(rareRune)).toEqual([]);
    expect(eventCues(epicRune)).toEqual(['drop_pop']);
    expect(eventCues(legendaryRune)).toEqual(['drop_pop']);
  });

  it('suppresses level_up during management while still advancing lastSeq, and records level_up once when unsuppressed', () => {
    const audio = createAudio(null);
    const seedEvents = [makeEvent(1, 10, { type: 'xp', amount: 10, heroIds: ['mw2'] })];
    audio.consume(seedEvents);

    const suppressedEvents = [
      ...seedEvents,
      makeEvent(2, 11, {
        type: 'xp',
        amount: 500,
        heroIds: ['mw2'],
        levels: [{ id: 'mw2', levelBefore: 1, levelAfter: 2 }],
      }),
    ];
    audio.consume(suppressedEvents, { suppressLevelUp: true });
    expect(audio.debug().played).toEqual([]);

    // Re-consuming the same events without suppression does NOT replay seq 2 because lastSeq advanced.
    audio.consume(suppressedEvents, { suppressLevelUp: false });
    expect(audio.debug().played).toEqual([]);

    // A new level-up event with suppressLevelUp: false records 'level_up' once (cooldown gates immediate repeats).
    const liveEvents = [
      ...suppressedEvents,
      makeEvent(3, 12, {
        type: 'xp',
        amount: 500,
        heroIds: ['mw2', 'hu1'],
        levels: [
          { id: 'mw2', levelBefore: 2, levelAfter: 3 },
          { id: 'hu1', levelBefore: 1, levelAfter: 2 },
        ],
      }),
      makeEvent(4, 13, {
        type: 'xp',
        amount: 500,
        heroIds: ['priest'],
        levels: [{ id: 'priest', levelBefore: 1, levelAfter: 2 }],
      }),
    ];
    audio.consume(liveEvents, { suppressLevelUp: false });
    expect(audio.debug().played).toEqual(['level_up']);
  });
});
