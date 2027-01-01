/** Presentation grouping for floating combat numbers. Pure; no RNG. */

export type CombatLabelKind = 'hit' | 'crit' | 'dot' | 'heal' | 'shield';

export type CombatLabelInput = {
  targetId: string;
  tick: number;
  amount: number;
  heal?: boolean;
  dot?: boolean;
  crit?: boolean;
  shield?: boolean;
  side?: 'hero' | 'enemy';
};

export type CombatLabelGroup = {
  key: string;
  kind: CombatLabelKind;
  targetId: string;
  tick: number;
  amount: number;
  heal: boolean;
  dot: boolean;
  crit: boolean;
  shield: boolean;
  side?: 'hero' | 'enemy';
};

export function combatLabelKind(event: Pick<CombatLabelInput, 'heal' | 'dot' | 'crit' | 'shield'>): CombatLabelKind {
  if (event.shield) return 'shield';
  if (event.heal) return 'heal';
  if (event.crit) return 'crit';
  if (event.dot) return 'dot';
  return 'hit';
}

/** Bucket key so crits and shield absorbs never coalesce with normal hits, DoTs, or heals. */
export function combatLabelKey(event: Pick<CombatLabelInput, 'targetId' | 'tick' | 'heal' | 'dot' | 'crit' | 'shield'>, bucket: number): string {
  return `${event.targetId}:${combatLabelKind(event)}:${Math.floor(event.tick / bucket)}`;
}

export function groupCombatLabels(events: readonly CombatLabelInput[], bucket: number): CombatLabelGroup[] {
  const groups = new Map<string, CombatLabelGroup>();
  for (const event of events) {
    const kind = combatLabelKind(event);
    const key = combatLabelKey(event, bucket);
    const old = groups.get(key);
    if (old) {
      old.amount += event.amount;
      continue;
    }
    groups.set(key, {
      key, kind, targetId: event.targetId, tick: event.tick, amount: event.amount,
      heal: kind === 'heal', dot: kind === 'dot', crit: kind === 'crit', shield: kind === 'shield',
      ...(event.side ? { side: event.side } : {}),
    });
  }
  return [...groups.values()];
}
