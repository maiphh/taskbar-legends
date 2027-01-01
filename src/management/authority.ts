import { questRows, setQuestDay, utcDay } from '../core/quests';
import { nextGoal, type Goal } from '../core/goals';
import { altarReason, altarShelf, type AltarShelf } from '../core/shard-altar';
import { skillRankReason } from '../core/skill-tomes';
import { evolveReason, feedReason } from '../core/hero-progression';
import { unlockedFloors } from '../core/halls';
import { z } from 'zod';
import { activeSalvageRules, CONFIG, type Rarity } from '../config';
import { recruitMeters, ticketBalance, heroStats, isEquipped, salvageGold, salvageManyGear, partyBasicDpsForStats, partyGearUtilityGain, upgradeCost, ENHANCE_TARGETS } from '../core/economy';
import { goldChange } from '../core/events';
import { input } from '../core/game';
import { offlineProjection } from '../core/save';
import type { OfflineProjection } from '../core/save';
import { actionSchema, ticketTypeSchema, cloneState, itemIdSchema, parseState } from '../core/model';
import type { GameState } from '../core/model';
import { runeEnhanceCost, runeSlots, wornBy } from '../core/runes';

const requestSchema = z.object({ clientId: z.string().min(1).max(80), requestId: z.string().min(1).max(120), expectedRevision: z.number().int().nonnegative(), action: z.unknown() }).strict();
// Explicit player commands share the management revision/replay boundary.
const managementActionSchema = z.union([
  actionSchema,
  z.object({ type: z.literal('pullMany'), count: z.union([z.literal(1), z.literal(10)]), ticket: ticketTypeSchema.optional() }).strict(),
  z.object({ type: z.literal('unequip'), heroId: z.string(), gearId: itemIdSchema }).strict(),
  z.object({ type: z.literal('salvage'), gearId: itemIdSchema }).strict(),
  z.object({ type: z.literal('salvageMany'), gearIds: z.array(itemIdSchema).min(1).max(CONFIG.gear.inventoryCap), levelZeroOnly: z.boolean().optional() }).strict(),
]);
type ManagementAction = z.infer<typeof managementActionSchema>;
export type ManagementCommand = ManagementAction;
export interface ManagementSnapshot {
  revision: number; paused: boolean; tick: number; gold: number; tickets: number; pity: number; lockMax: number; combatRules: GameState['combatRules']; progress: GameState['progress']; phase: GameState['phase'];
  shards: number; altar: AltarShelf;
  offline: OfflineProjection;
  halls: GameState['halls']; materials: GameState['materials'];
  highestCleared: number; roster: GameState['roster']; partyIds: string[]; deployedPartyIds: string[]; partyPreset?: GameState['partyPreset']; inventory: GameState['inventory']; pendingChoice?: GameState['pendingChoice'];
  runes: GameState['runes'];
  heroStats: Record<string, ReturnType<typeof heroStats>>; stats: GameState['stats']; balance: string; pityLegendary?: number; pityNewHero?: number; gearFortune?: number;
  eliteTickets: number;
  quests: { step: number; day: number; rows: ReturnType<typeof questRows> };
  /** Next-goal banner. */
  goal: Goal | null;
  speed: GameState['speed'];
  recruit: { cost: number; normal: ReturnType<typeof recruitMeters>; elite: ReturnType<typeof recruitMeters>; beginnerRemaining: number };
  recentPulls: { seq: number; heroId: string; rarity: Rarity; duplicate: boolean; reward?: 'copy' | 'gold' | 'tome' | 'shards' | 'stone'; pity: string | boolean | null }[];
  lastEnhance?: Extract<GameState['events'][number]['data'], { type: 'enhanceAttempt' }>;
  lastAutoEnhance?: Extract<GameState['events'][number]['data'], { type: 'autoEnhance' }>;
  lastQuickEquip?: Extract<GameState['events'][number]['data'], { type: 'quickEquip' }>;
  lastUseBestRunes?: Extract<GameState['events'][number]['data'], { type: 'useBestRunes' }>;
  lastRuneAutoEnhance?: Extract<GameState['events'][number]['data'], { type: 'runeAutoEnhance' }>;
}
export interface HeroGearComparison { before: ReturnType<typeof heroStats>; after: ReturnType<typeof heroStats>; delta: { maxHp: number; atk: number; def: number; spd: number; basicDps: number }; partyUtilityGain: number }
export interface ManagementReply { accepted: boolean; requestId: string; revision: number; snapshot: ManagementSnapshot; reason?: string }
interface CachedReply { fingerprint: string; reply: ManagementReply }

/** One authority for all compact management actions. Ordinary simulation ticks do not invalidate selections. */
export class ManagementAuthority {
  private revision = 0;
  private available = true;
  private readonly replay = new Map<string, CachedReply>();
  constructor(private state: GameState, private paused = false, private readonly onCommit?: (state: GameState) => void, private readonly now = Date.now) {
    setQuestDay(state, utcDay(now()));
  }
  private shelf(): AltarShelf { return altarShelf(this.state, utcDay(this.now())); }
  getState(): GameState { return this.state; }
  isPaused(): boolean { return this.paused; }
  setAvailable(available: boolean): void { this.available = available; }
  setPaused(paused: boolean): void { if (this.paused !== paused) { this.paused = paused; this.revision += 1; } }
  replaceState(next: GameState): void { this.state = parseState(cloneState(next)); this.revision += 1; this.onCommit?.(this.state); }
  snapshot(): ManagementSnapshot {
    setQuestDay(this.state, utcDay(this.now()));
    const { tick, gold, tickets, pity, combatRules, partyPreset, progress, phase, highestCleared, roster, partyIds, inventory, pendingChoice, stats, balance, pityLegendary, pityNewHero, gearSinceLegendary } = this.state;
    const derivedStats = Object.fromEntries(roster.map(hero => [hero.id, heroStats(this.state, hero)]));
    const recruit = { cost: CONFIG.gacha.costTickets, normal: recruitMeters(this.state), elite: recruitMeters(this.state, 'elite'),
      beginnerRemaining: this.state.elite.foundLegendary ? 0 : Math.max(0, CONFIG.eliteRecruit.firstLegendaryBy - this.state.elite.pulls) };
    const quests = { day: this.state.quests.day, step: this.state.quests.step, rows: questRows(this.state) };
    const recentPulls = this.state.events.filter(event => event.data.type === 'pull').slice(-10).map(event => event.data.type === 'pull' ? ({ seq: event.seq, heroId: event.data.heroId,
      rarity: event.data.rarity, duplicate: event.data.duplicate, reward: event.data.reward, pity: event.data.pity }) : null).filter((value): value is NonNullable<typeof value> => value !== null);
    return structuredClone({ quests, goal: nextGoal(this.state), speed: this.state.speed, eliteTickets: this.state.eliteTickets, shards: this.state.shards, altar: this.shelf(), revision: this.revision, paused: this.paused, tick, gold, tickets, pity, lockMax: activeSalvageRules().lockMax, combatRules, halls: this.state.halls, materials: this.state.materials, offline: offlineProjection(this.state), ...(partyPreset ? { partyPreset } : {}), progress, phase, highestCleared, roster, partyIds, deployedPartyIds: this.state.party.map(hero => hero.sourceId), inventory, runes: this.state.runes,
      heroStats: derivedStats, recruit, recentPulls,
      lastEnhance: [...this.state.events].reverse().map(event => event.data).find((data): data is Extract<typeof data, { type: 'enhanceAttempt' }> => data.type === 'enhanceAttempt'),
      lastAutoEnhance: [...this.state.events].reverse().map(event => event.data).find((data): data is Extract<typeof data, { type: 'autoEnhance' }> => data.type === 'autoEnhance'),
      lastQuickEquip: [...this.state.events].reverse().map(event => event.data).find((data): data is Extract<typeof data, { type: 'quickEquip' }> => data.type === 'quickEquip'),
      lastUseBestRunes: [...this.state.events].reverse().map(event => event.data).find((data): data is Extract<typeof data, { type: 'useBestRunes' }> => data.type === 'useBestRunes'),
      lastRuneAutoEnhance: [...this.state.events].reverse().map(event => event.data).find((data): data is Extract<typeof data, { type: 'runeAutoEnhance' }> => data.type === 'runeAutoEnhance'),
      ...(pendingChoice ? { pendingChoice } : {}), stats, balance, ...(pityLegendary === undefined ? {} : { pityLegendary }), ...(pityNewHero === undefined ? {} : { pityNewHero }), ...(gearSinceLegendary === undefined ? {} : { gearFortune: gearSinceLegendary }) });
  }
  compareGear(heroId: string, gearId: string): HeroGearComparison | null {
    const currentHero = this.state.roster.find(hero => hero.id === heroId), currentGear = this.state.inventory.find(item => item.id === gearId);
    if (!currentHero || !currentGear) return null;
    const before = heroStats(this.state, currentHero), draft = { ...this.state, roster: this.state.roster.map(value => ({ ...value, equipment: { ...value.equipment } })) } as GameState;
    const hero = draft.roster.find(value => value.id === heroId)!, gear = draft.inventory.find(value => value.id === gearId)!;
    for (const owned of draft.roster) if (owned.id !== heroId && owned.equipment[gear.slot] === gear.id) owned.equipment[gear.slot] = null;
    hero.equipment[gear.slot] = gear.id;
    const after = heroStats(draft, hero), dps = (value: ReturnType<typeof heroStats>) => partyBasicDpsForStats(heroId, value);
    return { before, after, delta: { maxHp: after.maxHp - before.maxHp, atk: after.atk - before.atk, def: after.def - before.def,
      spd: after.spd - before.spd, basicDps: dps(after) - dps(before) }, partyUtilityGain: partyGearUtilityGain(this.state, heroId, gear.id) };
  }
  execute(value: unknown): ManagementReply {
    setQuestDay(this.state, utcDay(this.now()));
    const partial = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
    let raw: z.infer<typeof requestSchema>, action: ManagementAction;
    try { raw = requestSchema.parse(value); action = managementActionSchema.parse(raw.action); }
    catch (error) { return this.reply(false, typeof partial.requestId === 'string' ? partial.requestId.slice(0, 120) : '', `Invalid management request: ${error instanceof Error ? error.message : String(error)}`); }
    if (!this.available) return this.reply(false, raw.requestId, 'Game commands are paused while the game is hidden or save restoration is in progress.');
    const fingerprint = JSON.stringify(action), key = `${raw.clientId}:${raw.requestId}`;
    const prior = this.replay.get(key);
    if (prior) return prior.fingerprint === fingerprint ? structuredClone(prior.reply) : this.reply(false, raw.requestId, 'Request id was already used for a different action.');
    let reply: ManagementReply;
    if (raw.expectedRevision !== this.revision) reply = this.reply(false, raw.requestId, 'The view is out of date. Review the refreshed state and try again.');
    else {
      const reason = this.validate(action);
      if (reason) reply = this.reply(false, raw.requestId, reason);
      else {
        const draft = cloneState(this.state), before = JSON.stringify(draft);
        if (action.type === 'unequip') {
          const hero = draft.roster.find(value => value.id === action.heroId)!;
          const item = draft.inventory.find(value => value.id === action.gearId)!;
          hero.equipment[item.slot] = null;
          draft.economyRevision += 1;
        } else if (action.type === 'salvage') {
          const index = draft.inventory.findIndex(item => item.id === action.gearId);
          const item = draft.inventory.splice(index, 1)[0]!;
          goldChange(draft, salvageGold(item), 'salvage');
        } else if (action.type === 'salvageMany') {
          salvageManyGear(draft, action.gearIds, { levelZeroOnly: action.levelZeroOnly });
        } else if (action.type === 'pullMany') {
          for (let i = 0; i < action.count; i++) input(draft, { type: 'pull', ticket: action.ticket });
        } else {
          input(draft, action);
        }
        const parsed = parseState(draft);
        if (JSON.stringify(parsed) === before) reply = this.reply(false, raw.requestId, 'That action is no longer available.');
        else { this.state = parsed; this.revision += 1; this.onCommit?.(this.state); reply = this.reply(true, raw.requestId); }
      }
    }
    this.replay.set(key, { fingerprint, reply: structuredClone(reply) });
    while (this.replay.size > 256) this.replay.delete(this.replay.keys().next().value as string);
    return reply;
  }
  executeManyPulls(request: { clientId: string; requestId: string; expectedRevision: number; count: 1 | 10; ticket?: unknown }): ManagementReply {
    const { count, ticket, ...envelope } = request;
    return this.execute({ ...envelope, action: { type: 'pullMany', count, ticket } });
  }
  private validate(action: ManagementAction): string | undefined {
    const state = this.state;
    switch (action.type) {
      case 'equipRune': case 'unequipRune': case 'useBestRunes': case 'unequipAllRunes': {
        if (state.highestCleared < CONFIG.runes.unlockStage) return 'Runes unlock after 1-10.';
        const hero = state.roster.find(value => value.id === action.heroId); if (!hero) return 'Hero unavailable.';
        if (action.type === 'equipRune' && !state.runes.some(rune => rune.id === action.runeId)) return 'Rune unavailable.';
        if (action.type === 'unequipRune' && !runeSlots(hero)[action.slot - 1]) return 'Slot is empty.';
        if (action.type === 'unequipAllRunes' && !runeSlots(hero).some(Boolean)) return 'No runes equipped.';
        return;
      }
      case 'enhanceRune': case 'autoEnhanceRune': case 'lockRune': case 'salvageRune': {
        const rune = state.runes.find(value => value.id === action.runeId); if (!rune) return 'Rune unavailable.';
        if (action.type === 'lockRune') return action.locked && !rune.locked && state.runes.filter(value => value.locked).length >= CONFIG.runes.lockMax ? 'Rune lock cap reached.' : undefined;
        if (action.type === 'salvageRune') return rune.locked || wornBy(state, rune.id) ? 'Locked or equipped runes cannot be salvaged.' : undefined;
        if (rune.level >= 15) return 'Rune is at maximum level.';
        if (action.type === 'autoEnhanceRune') return action.target <= rune.level ? 'Choose a higher target.' : undefined;
        return state.gold < runeEnhanceCost(rune) ? 'Not enough gold.' : undefined;
      }
      case 'releaseHero': case 'buyAltar': case 'refreshAltar': return altarReason(state, state.party.map(unit => unit.sourceId), this.shelf(), action);
      case 'rankSkill': return skillRankReason(state, action);
      case 'feedRations': return feedReason(state, action);
      case 'evolveHero': return evolveReason(state, action);
      case 'pull': case 'pullMany': {
        const cost = CONFIG.gacha.costTickets * (action.type === 'pullMany' ? action.count : 1);
        return ticketBalance(state, action.ticket ?? 'normal') < cost ? `Recruiting requires ${cost} ${action.ticket ?? 'normal'} tickets.` : undefined;
      }
      case 'upgrade': case 'autoEnhance': {
        const item = state.inventory.find(value => value.id === action.gearId);
        if (!item) return 'That item is no longer in the stash.';
        if (item.level >= CONFIG.gear.upgrade.maxLevel) return 'That item is already at maximum level.';
        if (action.type === 'autoEnhance') return !ENHANCE_TARGETS.includes(action.target) || action.target <= item.level ? 'Choose a target above the current level.' : undefined;
        const cost = upgradeCost(item); return state.gold < cost ? `Upgrade requires ${cost} gold.` : undefined;
      }
      case 'quickEquip': case 'unequipAll': return state.roster.some(hero => hero.id === action.heroId) ? undefined : 'That hero is not owned.';
      case 'unequip': {
        const hero = state.roster.find(value => value.id === action.heroId);
        return hero && Object.values(hero.equipment).includes(action.gearId) ? undefined : 'That item is no longer equipped on this hero.';
      }
      case 'salvage': {
        const item = state.inventory.find(value => value.id === action.gearId);
        if (!item) return 'That item is no longer in the stash.';
        if (item.locked) return 'Unlock the item before salvaging it.';
        return isEquipped(state, item.id) ? 'Unequip the item before salvaging it.' : undefined;
      }
      case 'salvageMany': {
        const requested = new Set(action.gearIds);
        const hasEligible = state.inventory.some(item =>
          requested.has(item.id)
          && !item.locked
          && !isEquipped(state, item.id)
          && !(action.levelZeroOnly && item.level > 0));
        return hasEligible ? undefined : 'No eligible items to salvage.';
      }
      case 'equip':
        if (!state.roster.some(hero => hero.id === action.heroId)) return 'That hero is not owned.';
        if (!state.inventory.some(item => item.id === action.gearId)) return 'That item is no longer in the stash.';
        return undefined;
      case 'lock': {
        const item = state.inventory.find(value => value.id === action.gearId);
        if (!item) return 'That item is no longer in the stash.';
        if ((item.locked === true) === action.locked) return 'That item already has this lock setting.';
        if (action.locked && state.inventory.filter(value => value.locked).length >= activeSalvageRules().lockMax) return `Lock limit ${activeSalvageRules().lockMax} reached.`;
        return undefined;
      }
      case 'party':
        if (new Set(action.heroIds).size !== action.heroIds.length || action.heroIds.some(id => !state.roster.some(hero => hero.id === id))) return 'Choose three distinct owned heroes.';
        return action.heroIds.every((id, index) => state.partyIds[index] === id) ? 'That party is already assigned.' : undefined;
      case 'lockHero': {
        const hero = state.roster.find(value => value.id === action.heroId);
        if (!hero) return 'That hero is not owned.';
        return (hero.partyLocked === true) === action.locked ? 'That hero already has this lock setting.' : undefined;
      }
      case 'chooseChest': return state.pendingChoice?.length ? undefined : 'There is no pending chest choice.';
      case 'pinHall': return action.floor <= unlockedFloors(state, action.hall) ? undefined : 'That floor is locked.';
      case 'unpinHall': return state.progress.kind === 'HALL' ? undefined : 'No hall is pinned.';
      case 'retry': return (state.progress.kind === 'HALL' && state.progress.floor !== state.progress.activeFloor) || state.progress.kind === 'FARMING' || state.progress.kind === 'BOSS_READY' ? undefined : 'Retry is not available now.';
      case 'autoParty': case 'autoEquip': return undefined;
    }
  }
  private reply(accepted: boolean, requestId: string, reason?: string): ManagementReply {
    return { accepted, requestId, revision: this.revision, snapshot: this.snapshot(), ...(reason ? { reason } : {}) };
  }
}
