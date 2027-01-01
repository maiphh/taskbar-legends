import { CONFIG, ticksForSeconds } from './config';
import { BODY } from './font';
import { guideSteps } from './core/quests';
import { runeIcon } from './core/runes';
import type { GameEvent, GameState, Unit } from './core/model';
import {
  gainToastLine,
  rewardGains,
  runeDropLabel,
  unlockAlertFor,
  walletGains,
  type ToastLine,
  type UnlockAlert,
  type WalletView,
} from './reward-feedback';

export const LEVEL_UP_CALLOUT_SECONDS = 1.1;
export const LEVEL_UP_CALLOUT_TICKS = ticksForSeconds(LEVEL_UP_CALLOUT_SECONDS);
export const LEVEL_UP_RISE_PX = 18;
export const LEVEL_UP_FRESH_TICKS = 8;

export interface LevelUpCallout {
  unitId: string;
  sourceId: string;
  levelBefore: number;
  levelAfter: number;
  tick: number;
  seq: number;
}

export interface LevelUpAnchor {
  x: number;
  headTop: number;
}

export interface LevelUpField {
  x: number;
  width: number;
  minY: number;
  maxY: number;
}

export interface LaidOutLevelUpCallout {
  unitId: string;
  sourceId: string;
  label: string;
  x: number;
  y: number;
  width: number;
  size: number;
  rise: number;
  alpha: number;
  visible: boolean;
}

export interface LiveAlertBaseline {
  state: GameState;
  step: number;
  highestCleared: number;
  eventSeq: number;
  wallet: WalletView;
}

export interface LiveToast {
  heading: string;
  lines: ToastLine[];
}

export interface DetectLiveAlertsOptions {
  managementOpen: boolean;
}

export interface DetectLiveAlertsResult {
  baseline: LiveAlertBaseline;
  unlockAlerts: UnlockAlert[];
  liveToast: LiveToast | null;
}

/** Snapshot of wallet balances used for positive-delta alert diffs. */
export function snapshotWalletView(state: GameState): WalletView {
  return {
    gold: state.gold,
    tickets: state.tickets,
    eliteTickets: state.eliteTickets,
    shards: state.shards,
    materials: {
      tomes: state.materials.tomes,
      rations: { ...state.materials.rations },
    },
    roster: state.roster.map(hero => ({ id: hero.id, stones: hero.stones })),
  };
}

export function createLiveAlertBaseline(state: GameState): LiveAlertBaseline {
  return {
    state,
    step: state.quests.step,
    highestCleared: state.highestCleared,
    eventSeq: state.eventSeq,
    wallet: snapshotWalletView(state),
  };
}

/**
 * Scan fresh combat `xp` events and resolve each `LevelChange.id` against deployed party units (`unit.sourceId`).
 * Benched heroes not present in `party` are silently skipped. Multiple hits for one unit keep the latest level.
 */
export function extractLevelUpCallouts(
  events: readonly GameEvent[],
  afterSeq: number,
  party: readonly Pick<Unit, 'id' | 'sourceId'>[],
  currentTick: number,
): LevelUpCallout[] {
  const byUnit = new Map<string, LevelUpCallout>();
  for (const event of events) {
    if (event.seq <= afterSeq) continue;
    const age = currentTick - event.tick;
    if (age < 0 || age >= LEVEL_UP_FRESH_TICKS) continue;
    const data = event.data;
    if (data.type !== 'xp' || !data.levels?.length) continue;
    for (const change of data.levels) {
      const unit = party.find(candidate => candidate.sourceId === change.id);
      if (!unit) continue;
      byUnit.set(unit.id, {
        unitId: unit.id,
        sourceId: change.id,
        levelBefore: change.levelBefore,
        levelAfter: change.levelAfter,
        tick: event.tick,
        seq: event.seq,
      });
    }
  }
  return [...byUnit.values()];
}

/**
 * Compute pixel-snapped rising position, stepped alpha fade, and lane bounds clamping for a battlefield `LV N!` callout.
 */
export function layoutLevelUpCallout(
  callout: Pick<LevelUpCallout, 'unitId' | 'sourceId' | 'levelAfter'>,
  anchor: LevelUpAnchor,
  field: LevelUpField,
  ageTicks: number,
  reducedMotion: boolean,
  measuredWidth?: number,
): LaidOutLevelUpCallout {
  const label = `LV ${callout.levelAfter}!`;
  const size = BODY;
  const width = Math.max(1, Math.ceil(measuredWidth ?? label.length * 7));
  const lifetime = LEVEL_UP_CALLOUT_TICKS;
  const visible = ageTicks >= 0 && ageTicks < lifetime;
  const t = visible ? Math.max(0, Math.min(1, ageTicks / lifetime)) : 1;
  const rise = reducedMotion || !visible ? 0 : Math.round(LEVEL_UP_RISE_PX * (1 - (1 - t) * (1 - t)));
  const alpha = !visible
    ? 0
    : ageTicks < Math.floor(lifetime * 0.64)
      ? 1
      : ageTicks < Math.floor(lifetime * 0.82)
        ? 0.7
        : 0.35;

  const minX = field.x + 4;
  const maxX = Math.max(minX, field.x + field.width - width - 4);
  const x = Math.max(minX, Math.min(maxX, Math.round(anchor.x - width / 2)));

  const minY = field.minY;
  const maxY = Math.max(minY, field.maxY - size);
  const originY = anchor.headTop - size - 6;
  const y = Math.max(minY, Math.min(maxY, Math.round(originY - rise)));

  return {
    unitId: callout.unitId,
    sourceId: callout.sourceId,
    label,
    x,
    y,
    width,
    size,
    rise,
    alpha,
    visible,
  };
}

const BATTLE_LOOT_KEYS = new Set(['basic', 'fine', 'rich', 'normal', 'elite']);

/**
 * Pure diff for live progression alerts: milestone unlocks (1-10, 2-10), walkthrough completions,
 * Epic/Legendary rune drops, and live battle Rations / Summon Ticket gains.
 */
export function detectLiveAlerts(
  before: LiveAlertBaseline | null,
  after: GameState,
  events: readonly GameEvent[],
  options: DetectLiveAlertsOptions,
): DetectLiveAlertsResult {
  const baseline = createLiveAlertBaseline(after);
  if (!before || before.state !== after) {
    return { baseline, unlockAlerts: [], liveToast: null };
  }

  const unlockAlerts: UnlockAlert[] = [];
  if (before.highestCleared < CONFIG.runes.unlockStage && after.highestCleared >= CONFIG.runes.unlockStage) {
    unlockAlerts.push(unlockAlertFor('runes'));
  }
  if (before.highestCleared < CONFIG.halls.hexes.unlockStage && after.highestCleared >= CONFIG.halls.hexes.unlockStage) {
    unlockAlerts.push(unlockAlertFor('hexes'));
  }

  let liveToast: LiveToast | null = null;
  if (after.quests.step > before.step && before.step < guideSteps.length) {
    const step = guideSteps[before.step]!;
    const lines = rewardGains(CONFIG.quests.newbie[step]).map(gainToastLine);
    if (lines.length) {
      liveToast = {
        heading: `Step ${before.step + 1}/${guideSteps.length} done · claim in Quests`,
        lines,
      };
    }
  } else {
    const foundLines: ToastLine[] = [];
    for (const event of events) {
      if (event.seq <= before.eventSeq) continue;
      const data = event.data;
      if (data.type === 'rune' && (data.rarity === 'epic' || data.rarity === 'legendary')) {
        const rune = after.runes.find(item => item.id === data.runeId);
        foundLines.push({
          iconPath: rune ? runeIcon(rune) : 'ui/icon-stone.png',
          text: runeDropLabel(data.rarity, data.slot),
        });
      }
    }
    if (!options.managementOpen && after.gold >= before.wallet.gold) {
      const battleLoot = walletGains(before.wallet, baseline.wallet).filter(gain => BATTLE_LOOT_KEYS.has(gain.key));
      for (const gain of battleLoot) foundLines.push(gainToastLine(gain));
    }
    if (foundLines.length) {
      liveToast = { heading: 'Found', lines: foundLines.slice(0, 3) };
    }
  }

  return { baseline, unlockAlerts, liveToast };
}
