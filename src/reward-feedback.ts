import { CONFIG, type Rarity, type RuneSlot } from './config';
import { shortHeroName } from './hero-name';
import type { Reward } from './core/quests';

/** What a reward toast lists: one line per currency, each with a CC0 UI icon. */
export type GainKey = 'gold' | 'normal' | 'elite' | 'shards' | 'tomes' | 'basic' | 'fine' | 'rich' | 'stone';
export interface Gain { key: GainKey; amount: number; heroId?: string }
export interface ToastLine { iconPath: string; text: string }
export type UnlockJump = { kind: 'runes' } | { kind: 'hexes' };
export interface UnlockAlert {
  id: 'runes-embers' | 'hexes';
  stage: number;
  heading: string;
  detail: string;
  iconPath: string;
  jump: UnlockJump;
}
export interface WalletView {
  gold: number; tickets: number; eliteTickets: number; shards: number;
  materials: { tomes: number; rations: { basic: number; fine: number; rich: number } };
  roster: readonly { id: string; stones: number }[];
}

export const gainIcon: Record<GainKey, string> = {
  gold: 'gold', normal: 'ticket', elite: 'ticket', shards: 'shard', tomes: 'tome',
  basic: 'ration-basic', fine: 'ration-fine', rich: 'ration-rich', stone: 'stone',
};
const nouns: Record<Exclude<GainKey, 'stone'>, [string, string]> = {
  gold: ['gold', 'gold'], normal: ['Normal ticket', 'Normal tickets'], elite: ['Elite ticket', 'Elite tickets'], shards: ['shard', 'shards'],
  tomes: ['Skill Tome', 'Skill Tomes'], basic: ['Basic Ration', 'Basic Rations'], fine: ['Fine Ration', 'Fine Rations'], rich: ['Rich Ration', 'Rich Rations'],
};
export function gainLabel(gain: Gain): string {
  const count = gain.amount.toLocaleString('en-US');
  if (gain.key === 'stone') return `+${count} ${gain.heroId ? shortHeroName(gain.heroId) + ' ' : ''}Stone${gain.amount === 1 ? '' : 's'}`;
  const [one, many] = nouns[gain.key];
  return `+${count} ${gain.amount === 1 ? one : many}`;
}

export function gainToastLine(gain: Gain): ToastLine {
  return { iconPath: `ui/icon-${gainIcon[gain.key]}.png`, text: gainLabel(gain) };
}

export function runeDropLabel(rarity: Rarity, slot: RuneSlot): string {
  const title = rarity.charAt(0).toUpperCase() + rarity.slice(1);
  return `${title} Rune · Slot ${slot}`;
}

export function unlockAlertFor(kind: UnlockJump['kind']): UnlockAlert {
  if (kind === 'runes') {
    return {
      id: 'runes-embers',
      stage: CONFIG.runes.unlockStage,
      heading: 'Unlocked: Runes & Hall of Embers',
      detail: 'Open Heroes → Runes or Stages → Reliquary Halls.',
      iconPath: 'ui/icon-stone.png',
      jump: { kind: 'runes' },
    };
  }
  return {
    id: 'hexes',
    stage: CONFIG.halls.hexes.unlockStage,
    heading: 'Unlocked: Hall of Hexes',
    detail: 'Open Stages → Reliquary Halls to farm Skill Tomes.',
    iconPath: 'ui/icon-tome.png',
    jump: { kind: 'hexes' },
  };
}

/** Positive balance changes between two wallet views. Spending is not a reward, so it is left out. */
export function walletGains(before: WalletView, after: WalletView): Gain[] {
  const gains: Gain[] = [];
  const add = (key: GainKey, delta: number, heroId?: string) => { if (delta > 0) gains.push(heroId ? { key, amount: delta, heroId } : { key, amount: delta }); };
  add('gold', after.gold - before.gold);
  add('normal', after.tickets - before.tickets);
  add('elite', after.eliteTickets - before.eliteTickets);
  add('shards', after.shards - before.shards);
  add('tomes', after.materials.tomes - before.materials.tomes);
  for (const size of ['basic', 'fine', 'rich'] as const) add(size, after.materials.rations[size] - before.materials.rations[size]);
  for (const hero of after.roster) add('stone', hero.stones - (before.roster.find(entry => entry.id === hero.id)?.stones ?? 0), hero.id);
  return gains;
}

/** A quest or guide reward as toast lines, in a stable order. */
export function rewardGains(reward: Reward): Gain[] {
  const order = ['gold', 'normal', 'elite', 'shards', 'basic'] as const;
  return order.filter(key => (reward[key] ?? 0) > 0).map(key => ({ key, amount: reward[key]! }));
}
