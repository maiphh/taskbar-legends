import { CONFIG, heroConfig, raritySchema, runeSetSchema, type RuneSlot } from '../config';
import audioManifest from '../audio-manifest.json';
import { AtlasLibrary } from '../atlas';
import { loadFonts } from '../font';
import { PixelUI, REVEAL_STAGE, shortHeroName, type RevealPull } from '../pixel-ui';
import { guideSteps, type QuestGroup, type Reward } from '../core/quests';
import type { Goal } from '../core/goals';
import { gainIcon, gainLabel, rewardGains, walletGains, type Gain } from '../reward-feedback';
import { ticketBalance, ticketRates, upgradeCost, salvageGold, enhanceRate, expectedEnhanceCost, ENHANCE_TARGETS, heroStats } from '../core/economy';
import { hallDrops, hallIds, hallLabel, rationSizes, unlockedFloors } from '../core/halls';
import { adjacentTab, heroTabs, isHeroTab, selectedEntry, sortedHeroes, type HeroTab } from './hero-model';
import { altarReason, releasePayout, type AltarAction } from '../core/shard-altar';
import { rankedActive, skillRankReason } from '../core/skill-tomes';
import { skillEffects } from './skill-model';
import type { Gear, HallId, EvolveHero, RankSkill, TicketType, Rune, RuneId } from '../core/model';
import { activeRuneSets, expectedRuneEnhanceCost, runeBonuses, runeDrawerItems, runeEnhanceCost, runeEnhanceRate, runeIcon, runeMainValue, runeShape, runeSlots } from '../core/runes';
import { displayPower, runeUtility } from '../core/power';
import { campaignPresentation } from '../core/selectors';
import { getPartyHeroDefinition } from '../core/party-definitions';
import type { GameState } from '../core/model';
import type { HeroGearComparison, ManagementCommand, ManagementReply, ManagementSnapshot } from './authority';
import type { CompactPrefs } from '../platform/desktop/compact-geometry';
import { formationDrop } from './formation';
import { ManagementTooltip } from './tooltip';
import { bulkSalvageCandidates, drawerItems, sortStashItems, sortUpgradeItems, type BulkSalvagePreset, type EquipSlot, type StashSort, type UpgradesSort } from './equip-model';
import { shouldRunManagementAnimation } from './animation';
import { heroRankLabel, heroStoneIcon, pullRewardText, renderEvolveConfirm, renderEvolve, renderLevelUp } from './progression-view';
import { rosterScroll, syncRosterRail } from './roster-scroll';
import { heroFrameStyle } from './rarity-frame';
import { heroGearStats, powerParts } from '../core/power';
import { roleIconName } from './role-icons';

export interface ManagementClient {
  snapshot(): Promise<ManagementSnapshot>;
  execute(action: ManagementCommand, revision: number, requestId: string): Promise<ManagementReply>;
  compare(heroId: string, gearId: string): Promise<HeroGearComparison | null>;
  pause(paused: boolean): Promise<void>;
  getAudio(): Promise<{ muted: boolean; volume: number; buses?: { music: number; sfx: number; ui: number } }>;
  setAudio(value: { muted: boolean; volume: number; buses?: { music: number; sfx: number; ui: number } }): Promise<void>;
  getCompactPrefs(): Promise<CompactPrefs>;
  setCompactPrefs(value: CompactPrefs): Promise<void>;
  getReducedMotion(): Promise<boolean>;
  setReducedMotion(value: boolean): Promise<void>;
  close(): void;
  /** Optional UI sound (ui_click, ui_open, ui_close, gacha cues); the host maps it to its audio buses. */
  cue?(key: string): void;
}
type Tab = 'home' | 'heroes' | 'formation' | 'recruit' | 'stages' | 'quests' | 'settings';
const esc = (value: string): string => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
const fmt = (value: number): string => Math.round(value).toLocaleString();
const heroName = (id: string): string => heroConfig(id).name
  .replace(/\s*\([^)]*\)/g, '')
  .replace(/\s*(?:\||[-–])\s*(?:asset|pack|sprite|sheet)\b.*$/ig, '').trim();
/** Card / slot label (mockups): drop the asset-pack prefixes so names fit 88 px cards (Warrior 2, Martial 1, King 2). */
const shortName = (id: string): string => shortHeroName(id);
const goalLead: Record<Goal['kind'], string> = { guide: 'Walkthrough', claim: 'Reward ready', evolve: 'Power up', levelUp: 'Power up', stage: 'Campaign', daily: 'Daily', milestone: 'Milestone' };
const altarOfferNames = { rationBasic: 'Basic Rations ×10', rationFine: 'Fine Rations ×5', tome: 'Skill Tome', ticket: 'Normal ticket' } as const;
const altarPrice = (id: keyof typeof altarOfferNames): string => {
  const price = CONFIG.shardAltar.prices[id];
  return `${price.shards} shards + ${fmt(price.gold)} gold`;
};
const altarYield = (id: string): string => {
  const { shards, tomes } = releasePayout(id);
  return `+${shards} shards${tomes ? ` · +${tomes} Tome${tomes === 1 ? '' : 's'}` : ''}`;
};
const roleBadge = (role: string): string => {
  const kind = roleIconName(role);
  return `<i class="px-v2-role ${esc(kind)}" title="${esc(role)}" aria-label="${esc(role)}"><img src="${asset(`ui/icon-role-${kind}.png`)}" width="16" height="16" alt=""><span class="px-sr">${esc(role.toUpperCase())}</span></i>`;
};
function activeSkillName(id: string): string {
  const names: Record<string, string> = { mw2: 'Guardian Shield', hk1: 'Second Wind', mw1: 'Cleave', hu1: 'Piercing Shot', priest: 'Restoration', ew1: 'Withering Hex', mk1: 'Rally', wiz: 'Fireball', mw3: 'Wide Cleave', mh1: 'Focused Burst', mh2: 'Quick Burst', hu2: 'Long Shot', hk2: 'Bulwark', fw: 'Blood Strike', ew2: 'Inferno', mk2: 'Iron Wall', mh3: 'Execution', ew3: 'Armor Break' };
  return names[id] ?? 'Signature Skill';
}
const pct = (value: number): string => `${Number((value * 100).toFixed(2))}%`;
function activeDescription(id: string, rank = 0) {
  const definition = getPartyHeroDefinition(id), ability = rankedActive(id, rank);
  switch (ability.kind) {
    case 'shield': return `Self-shield ${pct(ability.shieldFraction ?? 0)} max HP for ${ability.durationTurns} turns when threatened or below ${pct(ability.hpThreshold ?? 0)} HP; ${ability.cooldownTurns}-turn cooldown`;
    case 'selfHeal': return `Heal ${pct(ability.healCoefficient ?? 0)} max HP below ${pct(ability.hpThreshold ?? 0)} HP; ${ability.cooldownTurns}-turn cooldown`;
    case 'cleave': return `${pct(ability.coefficient ?? 0)} damage in ${ability.radius ?? 0} range, plus ${pct(ability.secondaryCoefficient ?? 0)} to one nearby foe; ${ability.cooldownTurns}-turn cooldown`;
    case 'projectile': return `${pct(ability.coefficient ?? 0)} ranged damage within ${definition.basic.range} range; ${ability.cooldownTurns}-turn cooldown`;
    case 'burstHeal': return `Heal ${pct(ability.healCoefficient ?? 0)} ATK to an ally below ${pct(ability.hpThreshold ?? 0)} HP; ${ability.cooldownTurns}-turn cooldown`;
    case 'weaken': return `Reduce enemy ATK ${pct(ability.atkReduction ?? 0)} and DEF ${pct(ability.defReduction ?? 0)} for ${ability.durationTurns} turns; ${ability.cooldownTurns}-turn cooldown`;
    case 'buff': return `Give the strongest ally +${pct(ability.atkBonus ?? 0)} ATK and +${pct(CONFIG.statusEffects?.effects.spdUp?.magnitude ?? 0)} SPD for ${ability.durationTurns} turns; ${ability.cooldownTurns}-turn cooldown`;
    case 'fireball': return `${pct(ability.coefficient ?? 0)} damage at a fixed ${ability.radius ?? 0} radius, ${pct(ability.secondaryCoefficient ?? 0)} to nearby foes; ${ability.cooldownTurns}-turn cooldown`;
    case 'singleBurst': return `${pct(ability.coefficient ?? 0)} damage to one foe within ${definition.basic.range} range; ${ability.cooldownTurns}-turn cooldown`;
    case 'selfSustain': return `${pct(ability.coefficient ?? 0)} melee damage and heal ${pct(ability.healCoefficient ?? 0)} max HP on a valid hit; ${ability.cooldownTurns}-turn cooldown`;
    case 'intercept': return `Intercept a committed hit within ${ability.range ?? 0} range`;
  }
}

export const TABS: readonly Tab[] = ['home', 'heroes', 'formation', 'recruit', 'stages', 'quests', 'settings'];
export const resolveManagementTab = (tab: Tab | 'gear'): Tab => tab === 'gear' ? 'heroes' : tab;
const TAB_LABEL: Record<Tab, string> = { home: 'Home', heroes: 'Heroes', formation: 'Formation', recruit: 'Recruit', stages: 'Stages', quests: 'Quests', settings: 'Settings' };
const GEAR_SLOTS = ['weapon', 'armor', 'charm'] as const;
type GearItem = ManagementSnapshot['inventory'][number];
type LoadoutHero = ManagementSnapshot['roster'][number];
type HeroEntry = { hero: LoadoutHero; id: string; level: number; name: string; rarity: ReturnType<typeof heroConfig>['rarity']; power: number };
const title = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
const itemTitle = (item: GearItem) => `${title(item.rarity)} ${item.slot}`;
const SLOT_ICON: Record<string, string> = { weapon: 'sword', armor: 'armor', charm: 'potion' };
const plural = (count: number, one: string, many = one + 's'): string => `${count} ${count === 1 ? one : many}`;
/** Whether an item carries the stat shown on a comparison row, so unrelated rows can be hidden. */
const itemTouches = (item: Gear, label: string): boolean => label === 'HP' ? item.stats.hp > 0 || item.stats.hpPct > 0 : label === 'ATK' ? item.stats.atk > 0 || item.stats.atkPct > 0 : label === 'DEF' ? item.stats.def > 0 : label === 'SPD' ? item.stats.speedPct > 0 : false;
const PRESETS = [{ value: 'balanced', label: 'Balanced' }, { value: 'fastFarm', label: 'Fast farm' }, { value: 'bossSustain', label: 'Boss sustain' }] as const;
const MENU = CONFIG.ui.compactMenu, SLIDER = MENU.widgets.slider, VOLUME_STEP = SLIDER.volume.step;
const BUS_DEFAULTS = audioManifest.defaultVolumes;
type Choice = { value: string; label: string; rarity?: string };
type AudioValue = { muted: boolean; volume: number; buses?: { music: number; sfx: number; ui: number } };
export type ManagementVariant = 'browser' | 'native';
type FormationGesture = { pointerId: number; heroId: string; sourceSlot: string | null; startX: number; startY: number; revision: number; partyIds: string[]; started: boolean; target: HTMLElement | null };
const asset = (path: string): string => new URL(`${import.meta.env.BASE_URL}${path}`, window.location.href).href;
const icon = (name: string): string => `<img class="px-icon" src="${asset(`ui/icon-${name}.png`)}" alt="" width="16" height="16">`;
const control = (id: string): string => `data-control="${esc(id)}"`;
const shortGold = (value: number): string => value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1e4 ? `${(value / 1e3).toFixed(1)}K` : fmt(value);
const step = (value: number): number => Math.round(Math.min(1, Math.max(0, Math.round(value / VOLUME_STEP) * VOLUME_STEP)) * 100) / 100;
/** 9-slice pixel button (compact-menu.md §4): 28 px; `selected` = gold label + 2 px gold bottom rule; `primary` = gold rule. */
function button(id: string, label: string, attrs = '', options: { selected?: boolean; disabled?: boolean; primary?: boolean; icon?: string; aria?: string; pip?: 'gold' | 'blue' | 'red'; className?: string } = {}): string {
  const classes = ['px-btn', options.primary ? 'px-primary' : '', options.className ?? ''].filter(Boolean).join(' ');
  return `<button type="button" class="${classes}" ${control(id)} ${attrs}${options.selected === undefined ? '' : ` aria-pressed="${options.selected}"`}${options.disabled ? ' disabled' : ''}${options.aria ? ` aria-label="${esc(options.aria)}"` : ''}>${options.icon ? icon(options.icon) : ''}<span class="px-btn-label">${esc(label)}</span>${options.pip ? `<i class="px-pip" data-pip="${options.pip}"></i>` : ''}</button>`;
}
/** Toggle (§4): 32×16 well, 12×12 knob; role=switch. */
function toggle(id: string, action: string, on: boolean, label: string, aria: string): string {
  return `<button type="button" class="px-toggle" role="switch" aria-checked="${on}" aria-label="${esc(aria)}" ${control(id)} data-action="${action}"><span class="px-well"><span class="px-knob"></span></span><span>${esc(label)}</span></button>`;
}
/** Slider (§4): 4 px track, blue fill, 8×12 gold thumb, 0..1 in 0.05 steps, % readout. */
/** compactMenu.settingsSliders: 28 px row, 72 px label at x=16, track at x=96, % readout at the track's right edge + 12. */
function slider(name: string, label: string, value: number, width: number): string {
  const pct = Math.round(value * 100), thumb = Math.round(value * (width - SLIDER.thumb[0]!));
  return `<div class="px-slider-row"><span class="px-slider-label">${esc(label)}</span><div class="px-slider" role="slider" tabindex="0" data-slider="${name}" ${control(`slider-${name}`)} aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${pct}%" style="width:${width}px"><span class="px-track"><span class="px-fill" style="width:${thumb + 4}px"></span></span><span class="px-thumb" style="left:${thumb}px"></span></div><span class="px-pct">${pct}%</span></div>`;
}
const shapeCache = new Map<string, string>();
/** rarityDrop shape cue (dot / diamond / star / crown) with its 1 px ink outline, as a data URL for <img>. */
function shape(rarity: string): string {
  const tier = raritySchema.safeParse(rarity); if (!tier.success) return '';
  let url = shapeCache.get(tier.data);
  if (url === undefined) {
    const spec = CONFIG.ui.rarityDrop.shapes[tier.data], map: readonly string[] = spec.map, colors: Record<string, string> = spec.colors, h = map.length, w = map[0]?.length ?? 0;
    const canvas = document.createElement('canvas'); canvas.width = w + 2; canvas.height = h + 2; const ctx = canvas.getContext('2d');
    const inked = (x: number, y: number) => { const cell = map[y]?.[x]; return cell !== undefined && cell !== '.'; };
    if (ctx) {
      ctx.fillStyle = CONFIG.ui.rarityDrop.outline.color;
      for (let y = -1; y <= h; y += 1) for (let x = -1; x <= w; x += 1) if (!inked(x, y) && (inked(x - 1, y) || inked(x + 1, y) || inked(x, y - 1) || inked(x, y + 1))) ctx.fillRect(x + 1, y + 1, 1, 1);
      for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const cell = map[y]?.[x]; if (cell && cell !== '.') { ctx.fillStyle = colors[cell] ?? '#ffffff'; ctx.fillRect(x + 1, y + 1, 1, 1); } }
    }
    url = canvas.toDataURL(); shapeCache.set(tier.data, url);
  }
  return `<img class="px-shape" src="${url}" alt="" width="${(CONFIG.ui.rarityDrop.shapes[tier.data].map[0]?.length ?? 0) + 2}" height="${CONFIG.ui.rarityDrop.shapes[tier.data].map.length + 2}">`;
}
const rarityText = (rarity: string, text = rarity.toUpperCase()): string => `<span class="px-rarity" data-rarity="${esc(rarity)}">${esc(text)}</span>`;
export interface ManagementViewOptions {
  /** Browser overlay and native window share the 1280×720 and 960×640 integer-zoom presets. */
  variant?: ManagementVariant;
  /** Sprite atlases for portraits and the gacha reveal; the native window creates its own. */
  atlas?: AtlasLibrary;
  /** Presentation clock for the reveal (the main window passes the debug-freezable PixelUI clock). */
  clock?: () => number;
}

/**
 * Seven-screen management UI in the PixelUI style: Galmuri display and metadata faces, panel/button 9-slices, palette tokens,
 * integer-scaled portraits, and pixel widgets only (button, dropdown, slider, toggle, exclusive pair). Polling updates values and only replaces view
 * contents when data or selection changes; the focused control is restored by its data-control id.
 */
export class ManagementView {
  private ticket: TicketType = 'normal';
  private bulkRevision: number | null = null;
  private questGroup: QuestGroup = 'Newbie';
  private rewardToastTimer = 0;
  private tab: Tab = 'home';
  private altarPage: 'release' | 'shop' | null = null;
  private altarHero = '';
  private altarFilter = 'all';
  private altarReview: { action: AltarAction; revision: number; opener: string } | null = null;
  private gearPage: 'loadouts' | 'stash' | 'upgrades' = 'loadouts';
  private stashSort: StashSort = 'score';
  private stashSalvageReview = '';
  private stashSalvageRevision = 0;
  private bulkSalvageOpen = false;
  private bulkSalvagePreset: BulkSalvagePreset = 'common';
  private bulkSalvageLevelZeroOnly = true;
  private bulkSalvageRevision = 0;
  private bulkSalvageIds: GearItem['id'][] = [];
  private upgradesSort: UpgradesSort = 'partyCost';
  private upgradesEnhanceFeedback: { gearId: string; success: boolean; from: number; to: number; cost: number } | null = null;
  private equipFilter = 'all';
  private salvageReview = '';
  private salvageRevision = 0;
  private stageChapter = 0;
  private stagePage: 'campaign' | 'overview' | HallId = 'campaign';
  private hallFloor = 1;
  private stageSelection = 0;
  private lockedHeroId = '';
  private snapshotValue: ManagementSnapshot | null = null;
  private selectedHero = '';
  private selectedGear = '';
  private selectedPartySlot: 0 | 1 | 2 = 0;
  private partyWorkspace: 'heroes' | 'formation' = 'heroes';
  private heroDetailTab: HeroTab = heroTabs[0];
  private skillReview: { action: RankSkill; revision: number } | null = null;
  private evolveReview: { action: EvolveHero; revision: number; returnFocus: string } | null = null;
  private detailsOpener: 'heroes' | 'formation' = 'heroes';
  private loadoutItemOpen = false;
  private equipOpen = false;
  private equipOpener: 'heroes' | 'formation' | 'gear' = 'heroes';
  private equipReturnFocusControl = '';
  private equipSlot: EquipSlot = 'weapon';
  private equipItem = '';
  private runeOpen = false;
  private runeSlot: RuneSlot = 1;
  private runeItem = '';
  private runeFilter = 'all';
  private runeEnhance = false;
  private runePicker = false;
  private runeTarget = 3;
  private runeResult: ManagementSnapshot['lastRuneAutoEnhance'];
  private runeNote = '';
  private readonly drawerMarkup = new WeakMap<HTMLElement, string>();
  private slotFilter = 'all';
  private rarityFilter = 'all';
  private ownerFilter = 'all';
  private heroRoleFilter = 'all';
  private heroRarityFilter = 'all';
  private upgradeReview: { item: GearItem; revision: number } | null = null;
  private enhancePanel = false;
  private enhancePicker = false;
  private enhanceTarget = 3;
  private enhanceResult: ManagementSnapshot['lastAutoEnhance'] = undefined;
  private enhanceFeedback = '';
  private gearNote = '';
  private gearNoteHero = '';
  private enhanceFeedbackTimer = 0;
  private showAbilities = false;
  private readonly rosterPanning: () => boolean;
  private powerDelta: { id: string; value: number; timer: number } | null = null;
  private openDropdown: string | null = null;
  private message = '';
  private closed = true;
  private generation = 0;
  private timer = 0;
  private animationTimer = 0;
  private animationClockOrigin = 0;
  private frozenAnimationElapsed = 0;
  private animationFrozen = false;
  private sequence = 0;
  private clientId = crypto.randomUUID();
  private contentKey = '';
  private layoutPreset = '';
  private restoreFocusControl = '';
  private detailsReturnFocusControl = '';
  private comparisonRequest: { key: string } | null = null;
  private comparison: HeroGearComparison | null = null;
  private audioValue: AudioValue = { muted: false, volume: 0.5 };
  private compactPrefs: CompactPrefs | null = null;
  private reducedMotionValue = false;
  private dragging: { name: string; pointerId: number } | null = null;
  private formationGesture: FormationGesture | null = null;
  private formationPending = false;
  private suppressFormationClick: { pointerId: number; heroId: string; sourceSlot: string | null; timer: number } | null = null;
  private deferredFormationRender = false;
  private readonly header: HTMLElement;
  private readonly nav: HTMLElement;
  private readonly status: HTMLElement;
  private readonly main: HTMLElement;
  private readonly footer: HTMLElement;
  private readonly revealHost: HTMLElement;
  private readonly revealCanvas: HTMLCanvasElement;
  private revealUi: PixelUI | null = null;
  private revealFrame = 0;
  private pulling = false;
  private campaignPending = false;
  private lastLegendaryDropSeq = 0;
  private atlas: AtlasLibrary | null;
  private readonly portraits = new Map<string, string>();
  private readonly variant: ManagementVariant;
  private readonly abort = new AbortController();
  private readonly tooltip: ManagementTooltip;
  constructor(private readonly root: HTMLElement, private readonly client: ManagementClient, private readonly onClose: () => void, private readonly options: ManagementViewOptions = {}) {
    void loadFonts().then(() => { this.contentKey = ''; this.renderContent(); }).catch(error => {
      this.message = `Local font could not load; using system text: ${String(error)}`; this.renderStatus();
    });
    this.variant = options.variant ?? 'browser'; this.atlas = options.atlas ?? null;
    this.root.classList.add('px-menu'); this.root.dataset.variant = this.variant;
    this.root.dataset.layout = 'v2';
    this.rosterPanning = rosterScroll(this.root, this.abort.signal, () => this.renderContent());
    this.tooltip = new ManagementTooltip(this.root);
    for (const [key, value] of Object.entries(CONFIG.ui.palette)) this.root.style.setProperty(`--px-${key}`, value);
    for (const tier of raritySchema.options) this.root.style.setProperty(`--px-rarity-${tier}`, CONFIG.ui.rarity[tier].label);
    for (const name of ['panel', 'button', 'hover', 'pressed', 'disabled', 'gold']) {
      this.root.style.setProperty(`--px-${name}-9slice`, `url("${asset(`ui/dungeon/${name}.png`)}")`);
    }
    this.root.innerHTML = `<header class="management-header"><h1>Taskbar Legends</h1><span class="px-run" data-run></span><button type="button" class="px-goal" data-goal ${control('next-goal')} hidden></button><button type="button" class="px-btn px-speed" data-action="speed" ${control('speed')}><span class="px-btn-label">1×</span></button><span class="px-wallet" data-wallet></span>${button('menu-close', 'X', 'data-close', { aria: 'Close management', className: 'px-close' })}</header>`
      + `<nav aria-label="Management tabs"></nav><div class="campaign-row"><span class="campaign-status" data-campaign></span><span data-campaign-action></span></div><div class="management-status" role="status" aria-live="polite"></div><div class="px-legendary-toast" role="status" aria-live="polite" hidden></div><div class="px-reward-toast" role="status" aria-live="polite" hidden></div><main></main><div class="px-divider"></div><footer class="px-footer"></footer>`
      + `<aside class="guide-hint gear-panel" aria-label="Newbie walkthrough" hidden></aside><section class="reveal-stage" aria-label="Recruit reveal" hidden><canvas width="${REVEAL_STAGE.width}" height="${REVEAL_STAGE.height}" role="img" aria-label="Recruit results" aria-describedby="recruit-result-description"></canvas><ul id="recruit-result-description" class="px-sr" aria-label="Recruit results"></ul><div class="reveal-controls"></div></section>`;
    this.header = this.root.querySelector('.management-header')!; this.nav = this.root.querySelector('nav')!;
    this.status = this.root.querySelector('.management-status')!; this.main = this.root.querySelector('main')!; this.footer = this.root.querySelector('footer')!;
    this.revealHost = this.root.querySelector('.reveal-stage')!; this.revealCanvas = this.revealHost.querySelector('canvas')!;
    this.renderNav();
    this.nav.addEventListener('click', event => {
      if (this.closed) return; const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-tab]') : null; if (!target?.dataset.tab) return;
      // Any tab click (including Recruit itself) leaves the reveal and shows that tab's body.
      this.cancelFormationGesture(); this.tooltip.hide(); this.stopReveal(); if (this.tab !== target.dataset.tab) this.client.cue?.('ui_click');
      this.altarPage = null; this.altarReview = null; this.gearPage = 'loadouts'; this.resetGearSubstate(); this.skillReview = null; this.evolveReview = null; this.equipOpen = false; this.tab = target.dataset.tab as Tab; if (this.tab === 'heroes') this.enterHeroes(); this.lockedHeroId = ''; this.openDropdown = null; this.contentKey = ''; this.renderContent(); this.renderNav();
    }, { signal: this.abort.signal });
    this.header.querySelector('[data-close]')?.addEventListener('click', () => this.close(), { signal: this.abort.signal });
    this.root.addEventListener('click', event => this.onClick(event), { signal: this.abort.signal });
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => this.syncAnimationClock(), { signal: this.abort.signal });
    document.addEventListener('visibilitychange', () => this.syncAnimationClock(), { signal: this.abort.signal });
    this.root.addEventListener('keydown', event => this.onKey(event), { signal: this.abort.signal });
    this.root.addEventListener('pointerdown', event => this.onPointer(event), { signal: this.abort.signal });
    this.root.addEventListener('pointermove', event => this.onPointer(event), { signal: this.abort.signal });
    this.root.addEventListener('pointerup', event => this.onPointer(event), { signal: this.abort.signal });
    this.root.addEventListener('pointercancel', event => this.onPointer(event), { signal: this.abort.signal });
    this.root.addEventListener('lostpointercapture', event => { if (event.target === this.root && this.formationGesture?.pointerId === (event as PointerEvent).pointerId && !this.root.hasPointerCapture((event as PointerEvent).pointerId)) this.cancelFormationGesture(); }, { signal: this.abort.signal });
    this.root.addEventListener('dragstart', event => { if (event.target instanceof Element && event.target.closest('.px-formation-view')) event.preventDefault(); }, { signal: this.abort.signal });
    document.addEventListener('pointerup', event => { if (this.formationGesture && !this.root.contains(event.target as Node)) this.cancelFormationGesture(); }, { signal: this.abort.signal });
    window.addEventListener('blur', () => this.cancelFormationGesture(), { signal: this.abort.signal });
    document.addEventListener('pointerdown', event => { if (this.openDropdown && !(event.target instanceof Node && this.root.contains(event.target))) { this.openDropdown = null; this.contentKey = ''; this.renderContent(); } }, { signal: this.abort.signal });
  }
  async open(tab: Tab | 'gear' = this.tab): Promise<void> {
    this.cancelFormationGesture();
    this.stopReveal(); this.openDropdown = null; this.tooltip.hide();
    this.skillReview = null; this.evolveReview = null;
    this.gearPage = 'loadouts'; this.resetGearSubstate(); this.equipOpen = false; this.enhancePanel = false; this.enhancePicker = false; this.enhanceResult = undefined; this.enhanceFeedback = ''; this.loadoutItemOpen = false; this.lockedHeroId = '';
    this.altarPage = null; this.altarReview = null;
    this.bulkRevision = null;
    this.tab = resolveManagementTab(tab);
    if (this.tab === 'heroes') this.enterHeroes();
    this.lockedHeroId = '';
    if (!this.closed) { this.contentKey = ''; this.renderContent(); this.renderNav(); return; }
    this.snapshotValue = null;
    this.closed = false; const generation = ++this.generation; this.clientId = crypto.randomUUID(); this.sequence = 0; this.root.hidden = false;
    this.startAnimationClock();
    this.client.cue?.('ui_open');
    try { [this.audioValue, this.compactPrefs, this.reducedMotionValue] = await Promise.all([this.client.getAudio(), this.client.getCompactPrefs(), this.client.getReducedMotion()]); } catch { /* window settings remain available from the main view */ }
    if (!this.isLive(generation)) return;
    this.syncAnimationClock();
    if (!this.atlas) this.atlas = new AtlasLibrary();
    void this.atlas.ready.then(() => { this.portraits.clear(); this.contentKey = ''; this.renderContent(); });
    await this.refresh(generation);
    if (!this.isLive(generation)) return;
    this.timer = window.setInterval(() => { if (this.isLive(generation)) void this.refresh(generation); }, 200);
    this.nav.querySelector<HTMLButtonElement>(`[data-tab="${this.tab}"]`)?.focus();
  }
  /** Re-render preset-dependent pixel geometry after the host resizes the management window. */
  setLayoutPreset(preset: string): void {
    if (this.layoutPreset === preset) return;
    this.layoutPreset = preset;
    this.contentKey = '';
    this.renderContent();
  }
  close(): void {
    window.clearTimeout(this.rewardToastTimer); this.root.querySelector<HTMLElement>('.px-reward-toast')?.toggleAttribute('hidden', true);
    window.clearTimeout(this.enhanceFeedbackTimer);
    if (this.powerDelta) window.clearTimeout(this.powerDelta.timer);
    this.powerDelta = null;
    this.generation += 1; window.clearInterval(this.timer); this.timer = 0;
    if (this.closed) return;
    this.cancelFormationGesture(); this.tooltip.hide(); this.stopReveal(); this.openDropdown = null;
    this.closed = true; this.stopAnimationClock(); this.client.cue?.('ui_close'); this.client.close(); this.onClose();
  }
  dispose(): void { this.close(); this.stopAnimationClock(); this.generation += 1; this.tooltip.dispose(); this.abort.abort(); this.root.replaceChildren(); }
  freezeAnimation(frozen: boolean): void {
    if (frozen === this.animationFrozen) return;
    if (frozen) this.frozenAnimationElapsed = this.animationElapsed();
    else this.animationClockOrigin = this.animationNow() - this.frozenAnimationElapsed;
    this.animationFrozen = frozen; this.root.dataset.frozen = String(frozen); if (this.revealUi) this.revealUi.animationFrozen = frozen; this.syncAnimationClock(); this.updateAnimatedPortraits();
  }
  private startAnimationClock(): void {
    this.animationClockOrigin = this.animationNow(); this.frozenAnimationElapsed = 0;
    this.syncAnimationClock();
  }
  private animationNow(): number { return this.options.clock?.() ?? performance.now(); }
  private animationElapsed(): number { return this.animationFrozen ? this.frozenAnimationElapsed : Math.max(0, this.animationNow() - this.animationClockOrigin); }
  private stopAnimationClock(): void { window.clearInterval(this.animationTimer); this.animationTimer = 0; }
  private syncAnimationClock(): void {
    this.root.dataset.reducedMotion = String(this.reducedMotionValue);
    if (!shouldRunManagementAnimation(this.closed, document.hidden, this.reducedMotionValue || matchMedia('(prefers-reduced-motion: reduce)').matches, this.animationFrozen)) this.stopAnimationClock();
    else if (!this.animationTimer) { this.animationTimer = window.setInterval(() => this.updateAnimatedPortraits(), 125); }
  }
  private updateAnimatedPortraits(): void {
    if (this.closed || document.hidden || this.animationFrozen || this.reducedMotionValue || matchMedia('(prefers-reduced-motion: reduce)').matches || !this.atlas) return;
    const elapsed = this.animationElapsed();
    for (const img of this.root.querySelectorAll<HTMLImageElement>('img.px-portrait[data-atlas-key]')) {
      const key = img.dataset.atlasKey!; const index = this.atlas.idleFrameIndex(key, elapsed); const frame = this.atlas.portraitFrame(key, index);
      if (frame) img.src = frame.toDataURL();
    }
  }
  presentLegendaryDrop(seq: number, message: string, itemSlot?: 'weapon' | 'armor' | 'charm'): void {
    if (this.closed || seq <= this.lastLegendaryDropSeq) return;
    this.lastLegendaryDropSeq = seq;
    const toast = this.root.querySelector<HTMLElement>('.px-legendary-toast'); if (!toast) return;
    toast.replaceChildren();
    toast.dataset.reducedMotion = String(this.reducedMotionValue || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));
    const slot = itemSlot ?? (/\b(armor|charm|weapon)\b/i.exec(message)?.[1]?.toLowerCase() as 'weapon' | 'armor' | 'charm' | undefined) ?? 'weapon';
    const icon = document.createElement('img'); icon.src = asset(`ui/icon-${SLOT_ICON[slot] ?? 'sword'}.png`); icon.alt = ''; icon.width = 32; icon.height = 32; icon.className = 'legendary-toast-icon';
    const copy = document.createElement('span'); copy.className = 'legendary-toast-copy';
    const title = document.createElement('b'); title.textContent = 'LEGENDARY DROP';
    const name = document.createElement('span'); name.textContent = message.replace(/^Legendary drop:\s*/i, '');
    copy.append(title, name); toast.append(icon, copy); toast.hidden = false; toast.classList.remove('legendary-pop'); void toast.offsetWidth; toast.classList.add('legendary-pop');
    window.setTimeout(() => { toast.hidden = true; }, 4000);
  }
  /** Debug/shot hook: the reveal in this menu, or null. */
  revealState(): ReturnType<PixelUI['revealState']> { return this.revealHost.hidden ? null : this.revealUi?.revealState() ?? null; }
  /** Dev-only entry point used by the screenshot step after __game.setSeed or __game.load. */
  debugOpenGear(step: 'items' | 'drawer' | 'detail' | 'enhance' | 'picker' | 'result', heroId?: string, slot?: EquipSlot, gearId?: string): void {
    const state = this.snapshotValue;
    if (!state) return;
    this.tab = 'heroes'; this.gearPage = 'loadouts'; this.heroDetailTab = 'items';
    this.selectedHero = state.roster.find(hero => hero.id === heroId)?.id ?? state.roster[0]?.id ?? '';
    this.equipOpen = false; this.enhancePanel = false; this.enhancePicker = false; this.enhanceResult = undefined;
    if (step !== 'items') {
      const item = state.inventory.find(value => value.id === gearId) ?? state.inventory.find(value => value.slot === (slot ?? 'weapon'));
      this.openEquip(this.selectedHero, slot ?? item?.slot ?? 'weapon', 'heroes', item?.id);
      if (step === 'enhance' || step === 'picker' || step === 'result') this.enhancePanel = true;
      if (step === 'picker') { this.enhancePicker = true; this.enhanceTarget = ENHANCE_TARGETS.find(level => level > (item?.level ?? 0)) ?? 15; }
      if (step === 'result' && item) this.enhanceResult = state.lastAutoEnhance ?? { type: 'autoEnhance', gearId: item.id, target: Math.max(3, item.level), from: Math.max(0, item.level - 1), to: item.level, attempts: 1, successes: 1, failures: 0, goldSpent: item.spent, stop: 'target' };
    }
    this.contentKey = ''; this.renderNav(); this.renderContent();
  }
  /** Dev hook for screenshots and deterministic rune UI inspection. */
  debugOpenRunes(step: 'tab' | 'drawer' | 'detail' | 'enhance' | 'picker' | 'result', heroId?: string, slot: RuneSlot = 1, runeId?: string): void {
    const state = this.snapshotValue; if (!state) return;
    this.tab = 'heroes'; this.gearPage = 'loadouts'; this.heroDetailTab = 'runes';
    this.selectedHero = heroId ?? state.partyIds[0] ?? state.roster[0]?.id ?? '';
    this.runeOpen = step !== 'tab'; this.runeSlot = slot; this.runeItem = runeId ?? state.runes.find(rune => rune.slot === slot)?.id ?? '';
    this.runeEnhance = ['enhance','picker','result'].includes(step); this.runePicker = step === 'picker';
    const rune = state.runes.find(value => value.id === this.runeItem);
    this.runeTarget = ENHANCE_TARGETS.find(level => level > (rune?.level ?? 0)) ?? 15;
    this.runeResult = step === 'result' && rune ? state.lastRuneAutoEnhance ?? { type:'runeAutoEnhance',runeId:rune.id,target:Math.max(3,rune.level),from:Math.max(0,rune.level-1),to:rune.level,attempts:1,successes:1,failures:0,goldSpent:rune.spent,stop:'target' } : undefined;
    this.contentKey = ''; this.renderNav(); this.renderContent();
  }
  /** Dev hook for Level Up, Evolve, and roster screenshots. */
  debugOpenProgression(tab: 'levelUp' | 'evolve' | 'roster', heroId?: string, confirm = false): void {
    const state = this.snapshotValue; if (!state) return;
    this.tab = 'heroes'; this.gearPage = 'loadouts'; this.partyWorkspace = 'heroes';
    this.selectedHero = state.roster.find(hero => hero.id === heroId)?.id ?? state.roster[0]?.id ?? '';
    this.heroDetailTab = tab === 'roster' ? 'items' : tab;
    this.skillReview = null; this.evolveReview = null; this.equipOpen = false; this.runeOpen = false;
    const hero = state.roster.find(value => value.id === this.selectedHero);
    if (confirm && tab === 'evolve' && hero && hero.evolve < 6) {
      this.evolveReview = { action: { type: 'evolveHero', heroId: hero.id, rank: hero.evolve + 1 }, revision: state.revision, returnFocus: 'evolve-stone' };
      this.restoreFocusControl = 'evolve-cancel';
    }
    this.contentKey = ''; this.renderNav(); this.renderContent();
  }
  private isLive(generation: number): boolean { return !this.closed && this.generation === generation; }
  private isNewer(next: ManagementSnapshot, current: ManagementSnapshot | null): boolean {
    return current === null || next.revision > current.revision || next.revision === current.revision && next.tick >= current.tick;
  }
  private async refresh(generation = this.generation): Promise<void> {
    if (!this.isLive(generation)) return;
    try {
      const fresh = await this.client.snapshot(); if (!this.isLive(generation) || !this.isNewer(fresh, this.snapshotValue)) return;
      const prior = this.snapshotValue; this.acceptSnapshot(fresh); this.renderHeader(); this.renderNav();
      if (!prior || this.contentSignature(prior) !== this.contentSignature(fresh)) { if (!this.dragging) this.renderContent(); }
    } catch (error) { if (this.isLive(generation)) { this.message = `Management could not refresh: ${String(error)}`; this.renderStatus(); } }
  }
  private acceptSnapshot(next: ManagementSnapshot): void {
    const previous = this.snapshotValue;
    this.snapshotValue = next;
    const hero = next.roster.find(h => h.id === this.selectedHero);
    const old = previous?.roster.find(h => h.id === this.selectedHero);
    if (!previous || !hero || !old) return;
    const delta = powerParts(hero, next.heroStats[hero.id]!, runeUtility(next,hero)).total - powerParts(old, previous.heroStats[old.id]!, runeUtility(previous,old)).total;
    if (!delta) return;
    if (this.powerDelta) window.clearTimeout(this.powerDelta.timer);
    this.powerDelta = { id: hero.id, value: delta, timer: window.setTimeout(() => {
      this.powerDelta = null; this.contentKey = ''; this.renderContent();
    }, CONFIG.view.stageCueSeconds * 1000) };
  }

  private contentSignature(value: ManagementSnapshot): string {
    const content = Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'revision' && key !== 'tick')); return JSON.stringify(content);
  }
  private renderHeader(): void {
    const state = this.snapshotValue; if (!state) return;
    const wallet = this.root.querySelector<HTMLElement>('[data-wallet]'), run = this.header.querySelector<HTMLElement>('[data-run]');
    if (wallet) wallet.innerHTML = `<span class="camp-wallet" aria-label="${state.gold} gold">${icon('gold')}${shortGold(state.gold)}</span><span class="camp-wallet" aria-label="${state.tickets} Normal tickets"><i class="ticket-icon"></i>${state.tickets} Normal</span><span class="camp-wallet" aria-label="${state.eliteTickets} Elite tickets"><i class="ticket-icon elite-ticket"></i>${state.eliteTickets} Elite</span><span class="camp-wallet altar-wallet" aria-label="${state.shards} shards">${icon('shard')}${fmt(state.shards)} shards</span>`;
    if (run) { run.textContent = state.paused ? 'BATTLE PAUSED' : 'BATTLE CONTINUES'; run.dataset.paused = String(state.paused); }
    if (wallet) this.header.style.setProperty('--px-wallet-w', `${wallet.offsetWidth}px`);
    this.renderGoal(state.goal);
    const speed = this.header.querySelector<HTMLButtonElement>('[data-action="speed"]');
    if (speed) {
      speed.querySelector('.px-btn-label')!.textContent = `${state.speed}×`; speed.dataset.speed = String(state.speed);
      speed.setAttribute('aria-label', `Battle speed ${state.speed}x. Activate for ${state.speed === 3 ? 1 : state.speed + 1}x. Offline rewards are not affected.`);
      speed.title = 'Battle speed (1x / 2x / 3x). Live battles and earnings run faster; offline rewards are unchanged.';
    }
    const campaign = campaignPresentation(state.progress, state.paused), label = this.root.querySelector<HTMLElement>('[data-campaign]'), actionHost = this.root.querySelector<HTMLElement>('[data-campaign-action]');
    if (label) { label.textContent = campaign.management; label.dataset.tone = campaign.tone; label.title = campaign.management; }
    if (actionHost) {
      const existing = actionHost.querySelector<HTMLButtonElement>('[data-action="retry"]');
      if (!campaign.action) {
        const hadFocus = actionHost.contains(document.activeElement);
        actionHost.replaceChildren();
        if (hadFocus) this.nav.querySelector<HTMLButtonElement>(`[data-tab="${this.tab}"]`)?.focus({ preventScroll: true });
      }
      else if (existing) { existing.textContent = campaign.action; existing.disabled = this.campaignPending; existing.setAttribute('aria-label', `${campaign.action}: start the next campaign encounter`); }
      else actionHost.innerHTML = button('campaign-retry', campaign.action, 'data-action="retry"', { primary: true, aria: `${campaign.action}: start the next campaign encounter` });
    }
  }
  /** Next-goal banner: one goal, its progress, and its reward. Activating it opens the goal's screen. */
  private renderGoal(goal: Goal | null): void {
    const host = this.header.querySelector<HTMLButtonElement>('[data-goal]'); if (!host) return;
    if (!goal) { host.hidden = true; host.dataset.html = ''; return; }
    const pct = goal.target > 0 ? Math.max(0, Math.min(100, Math.round(100 * goal.value / goal.target))) : 0;
    const lead = goal.step ? `Step ${goal.step.index}/${goal.step.total}` : goalLead[goal.kind];
    const rewards = rewardGains(goal.reward).slice(0, 2);
    const reward = rewards.length ? rewards.map(gain => `<span class="px-goal-reward">${icon(gainIcon[gain.key])}${esc(gainLabel(gain))}</span>`).join('')
      : `<span class="px-goal-reward">${goal.kind === 'evolve' || goal.kind === 'levelUp' ? 'More Power' : ''}</span>`;
    const html = `<span class="px-goal-top"><b>${esc(lead)}</b><span class="px-goal-title">${esc(goal.title)}</span></span>`
      + `<span class="px-goal-bottom"><i class="px-goal-bar" aria-hidden="true"><em style="width:${pct}%"></em></i>${reward}</span>`;
    host.hidden = false;
    if (host.dataset.html !== html) { host.innerHTML = html; host.dataset.html = html; }
    const rewardText = rewards.map(gainLabel).join(', ');
    host.setAttribute('aria-label', `Next goal: ${lead}. ${goal.title}. ${goal.value} of ${goal.target}.${rewardText ? ` Reward ${rewardText}.` : ''} Open.`);
    host.dataset.goalKind = goal.kind;
  }
  /** Banner click: open the goal's tab, hero page, or quest group. */
  openGoal(): void { this.jumpToGoal(); }
  private jumpToGoal(): void {
    const state = this.snapshotValue, goal = state?.goal; if (!state || !goal) return;
    this.client.cue?.('ui_click');
    this.cancelFormationGesture(); this.tooltip.hide(); this.stopReveal();
    this.altarPage = null; this.altarReview = null; this.gearPage = 'loadouts'; this.resetGearSubstate(); this.skillReview = null; this.evolveReview = null;
    this.equipOpen = false; this.loadoutItemOpen = false; this.lockedHeroId = ''; this.openDropdown = null; this.bulkRevision = null;
    const jump = goal.jump;
    if (jump.tab === 'quests' && guideSteps[state.quests.step] === 'journal') void this.command({ type: 'openQuests' });
    this.tab = jump.tab;
    if (jump.tab === 'heroes') {
      this.enterHeroes(); this.partyWorkspace = 'heroes';
      if (jump.heroTab) {
        this.selectedHero = state.roster.find(hero => hero.id === jump.heroId)?.id ?? state.partyIds[0] ?? state.roster[0]?.id ?? '';
        this.heroDetailTab = jump.heroTab;
        if (jump.heroTab === 'evolve' && guideSteps[state.quests.step] === 'evolve') void this.command({ type: 'openEvolve' });
      }
    }
    if (jump.questGroup) this.questGroup = jump.questGroup;
    this.contentKey = ''; this.renderContent(); this.renderNav();
  }
  /** Reward toast: what was gained, with icons, and the next goal underneath. */
  private presentReward(heading: string, gains: Gain[], next?: Goal | null): void {
    if (this.closed || !gains.length) return;
    const toast = this.root.querySelector<HTMLElement>('.px-reward-toast'); if (!toast) return;
    toast.dataset.reducedMotion = String(this.reducedMotionValue || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));
    toast.innerHTML = `<b>${esc(heading)}</b><ul>${gains.slice(0, 4).map(gain => `<li>${icon(gainIcon[gain.key])}${esc(gainLabel(gain))}</li>`).join('')}</ul>`
      + (next ? `<small>Next: ${esc(next.step ? `Step ${next.step.index}/${next.step.total} · ` : '')}${esc(next.title)}</small>` : '');
    toast.hidden = false; toast.classList.remove('reward-pop'); void toast.offsetWidth; toast.classList.add('reward-pop');
    window.clearTimeout(this.rewardToastTimer);
    this.rewardToastTimer = window.setTimeout(() => { toast.hidden = true; }, 3600);
  }
  /** Debug/shot hook: show the reward toast for a quest-style reward. */
  debugPresentReward(heading: string, reward: Reward): void { this.presentReward(heading, rewardGains(reward), this.snapshotValue?.goal); }
  /** Management destinations with 6×6 affordance pips for pending choices and available actions. */
  private renderNav(): void {
    const state = this.snapshotValue;
    const pips: Record<string, 'gold' | 'blue'> = !state ? {} : {
      ...(state.pendingChoice?.length ? { heroes: 'blue' as const } : {}),
      ...(state.quests.rows.some(q => q.status === 'Claim') ? { quests: 'gold' as const } : {}),
      ...(Math.max(state.tickets, state.eliteTickets) >= state.recruit.cost ? { recruit: 'gold' as const } : {}),
      ...(state.inventory.some(item => state.roster.some(hero => Object.values(hero.equipment).includes(item.id)) && item.level < CONFIG.gear.upgrade.maxLevel && upgradeCost(item) <= state.gold) ? { heroes: 'gold' as const } : {}),
    };
    const iconIndex: Record<Tab, number> = { home: 0, heroes: 1, formation: 2, recruit: 4, stages: 5, quests: 8, settings: 6 };
    const html = TABS.map(tab => `<button type="button" class="px-btn px-nav${tab === this.tab ? ' is-selected' : ''}" data-tab="${tab}" aria-current="${tab === this.tab ? 'page' : 'false'}"><span class="nav-icon" aria-hidden="true" style="--icon-x:${-iconIndex[tab] * 32}px"></span><span>${TAB_LABEL[tab]}</span>${pips[tab] ? `<i class="px-pip" data-pip="${pips[tab]}"></i>` : ''}</button>`).join('');
    if (this.nav.dataset.html === html) return;
    const focused = document.activeElement instanceof HTMLElement && this.nav.contains(document.activeElement) ? document.activeElement.dataset.tab : undefined;
    this.nav.innerHTML = html; this.nav.dataset.html = html; this.renderGuide();
    if (focused) this.nav.querySelector<HTMLButtonElement>(`[data-tab="${focused}"]`)?.focus({ preventScroll: true });
  }
  private renderStatus(): void {
    this.status.textContent = this.message;
    const inlineUpgrade = this.tab === 'heroes' && this.gearPage === 'upgrades' && !this.equipOpen && this.upgradesEnhanceFeedback !== null
      && (this.message === 'Enhancement success!' || this.message === 'Enhancement failed. Gold spent; level unchanged.');
    this.status.dataset.quiet = String(this.message === 'Updated.' || inlineUpgrade || (this.gearNote !== '' && this.message === this.gearNote));
  }
  private async settingRequest(operation: Promise<unknown>): Promise<void> {
    const generation = this.generation;
    try { await operation; }
    catch (error) { if (this.isLive(generation)) { this.message = `Setting could not be saved: ${String(error)}`; this.renderStatus(); } }
  }
  private async command(action: ManagementCommand, expectedRevision?: number): Promise<ManagementReply | null> {
    const generation = this.generation, current = this.snapshotValue; if (!current || !this.isLive(generation)) return null;
    try {
      const reply = await this.client.execute(action, expectedRevision ?? current.revision, `${this.clientId}:${++this.sequence}`);
      if (!this.isLive(generation)) return null;
      if (this.isNewer(reply.snapshot, this.snapshotValue)) this.acceptSnapshot(reply.snapshot);
      else await this.refresh(generation);
      if (!this.isLive(generation)) return null;
      if (reply.accepted) this.rewardFeedback(action, current, reply.snapshot);
      this.message = reply.accepted ? action.type === 'quickEquip' ? `${plural(reply.snapshot.lastQuickEquip?.changed ?? 0, 'item')} changed, Power ${reply.snapshot.lastQuickEquip?.powerDelta && reply.snapshot.lastQuickEquip.powerDelta > 0 ? '+' : ''}${reply.snapshot.lastQuickEquip?.powerDelta ?? 0}` : action.type === 'unequipAll' ? 'All equipped items moved to the bag.' : action.type === 'upgrade' ? (reply.snapshot.lastEnhance?.success ? 'Enhancement success!' : 'Enhancement failed. Gold spent; level unchanged.') : action.type === 'salvageMany' ? `Salvaged ${plural(Math.max(0, current.inventory.length - reply.snapshot.inventory.length), 'item')} for +${fmt(Math.max(0, reply.snapshot.gold - current.gold))} G.` : action.type === 'salvage' ? `Salvaged item for +${fmt(Math.max(0, reply.snapshot.gold - current.gold))} G.` : 'Updated.' : reply.reason ?? 'Action rejected. State refreshed.';
      if (reply.accepted && action.type === 'useBestRunes') { const result = reply.snapshot.lastUseBestRunes; this.message = `${result?.changed ?? 0} runes changed, Power ${(result?.powerDelta ?? 0) >= 0 ? '+' : ''}${result?.powerDelta ?? 0}`; this.runeNote = this.message; }
      if (reply.accepted && action.type === 'unequipAllRunes') { this.message = 'All runes unequipped.'; this.runeNote = this.message; }
      if (reply.accepted && action.type === 'autoEnhanceRune') { this.runeResult = reply.snapshot.lastRuneAutoEnhance; this.runePicker = false; }
      const gearAction = reply.accepted && (action.type === 'quickEquip' || action.type === 'unequipAll');
      this.gearNote = gearAction ? this.message : ''; this.gearNoteHero = gearAction ? this.selectedHero : '';
      if (reply.accepted && action.type === 'upgrade') {
        this.enhanceFeedback = this.message;
        window.clearTimeout(this.enhanceFeedbackTimer);
        this.enhanceFeedbackTimer = window.setTimeout(() => { this.enhanceFeedback = ''; this.contentKey = ''; this.renderContent(); }, 2200);
        if (this.tab === 'heroes' && this.gearPage === 'upgrades' && !this.equipOpen && reply.snapshot.lastEnhance) {
          const last = reply.snapshot.lastEnhance;
          this.upgradesEnhanceFeedback = { gearId: action.gearId, success: last.success, from: last.from, to: last.to, cost: last.cost };
        }
      }
      if (reply.accepted && action.type === 'autoEnhance') { this.enhanceResult = reply.snapshot.lastAutoEnhance; this.enhancePicker = false; }
      this.renderHeader(); this.renderNav(); this.contentKey = ''; this.renderContent(); this.renderStatus();
      return reply;
    } catch (error) { if (this.isLive(generation)) { this.message = `Action was not applied: ${String(error)}`; await this.refresh(generation); if (this.isLive(generation)) this.renderStatus(); } return null; }
    finally { if (action.type === 'retry') { this.campaignPending = false; this.renderHeader(); } }
  }
  private rewardFeedback(action: ManagementCommand, before: ManagementSnapshot, after: ManagementSnapshot): void {
    const stepDone = after.quests.step > before.quests.step && before.quests.step < guideSteps.length;
    if (action.type === 'claimQuest') {
      const row = before.quests.rows.find(entry => entry.id === action.id);
      this.presentReward(row ? `Claimed: ${row.title}` : 'Reward claimed', walletGains(before, after), after.goal);
    } else if (action.type === 'chooseChest') {
      this.presentReward('Chest opened', walletGains(before, after), after.goal);
    } else if (stepDone) {
      const step = guideSteps[before.quests.step]!;
      this.presentReward(`Step ${before.quests.step + 1}/${guideSteps.length} done · claim in Quests`, rewardGains(CONFIG.quests.newbie[step]), after.goal);
    }
  }
  /** Recruit: commit the pulls through the authority, then play the PixelUI gacha reveal (gacha.md) for exactly those pull events. */
  private async recruitPull(count: 1 | 10, revision?: number): Promise<void> {
    const before = this.snapshotValue; if (!before || this.pulling) return;
    this.pulling = true;
    try {
      const lastSeq = before.recentPulls.at(-1)?.seq ?? -1;
      this.stopReveal();
      const reply = await this.command({ type: 'pullMany', count, ticket: this.ticket }, revision);
      if (!reply?.accepted) return;
      const pulls: RevealPull[] = reply.snapshot.recentPulls.filter(pull => pull.seq > lastSeq).map(pull => {
        const rarity = raritySchema.parse(pull.rarity);
        return { heroId: pull.heroId, rarity, pity: pull.pity !== false && pull.pity !== null,
          badge: !pull.duplicate ? 'new' : pull.reward === 'shards' ? 'shards' : 'stone', gold: Math.round(CONFIG.runtime.duplicateGold * CONFIG.rarity.statMult[rarity]) };
      });
      if (!pulls.length || this.closed || this.tab !== 'recruit') return;
      const ui = this.ensureRevealUi();
      this.tooltip.hide();
      this.revealHost.hidden = false; this.root.classList.add('reveal-active');
      this.updateRevealDescription([]);
      ui.playReveal(count, pulls, reply.snapshot.stats.pulls - pulls.length); this.drawReveal();
      this.revealHost.querySelector<HTMLButtonElement>('[data-control="reveal-skip"], [data-control="reveal-ok"]')?.focus({ preventScroll: true });
    } finally { this.pulling = false; }
  }
  private ensureRevealUi(): PixelUI {
    if (this.revealUi) return this.revealUi;
    this.atlas ??= new AtlasLibrary();
    const ui = new PixelUI(this.atlas, this.revealHost.querySelector<HTMLElement>('.reveal-controls')!);
    ui.animationFrozen = this.animationFrozen;
    if (this.options.clock) { const clock = this.options.clock; ui.clock = () => clock(); }
    ui.managementIdleClock = () => this.animationElapsed();
    ui.onCue = key => this.client.cue?.(key);
    ui.onRedraw = () => this.drawReveal();
    ui.onRevealAgain = count => { if (count === 10) { this.stopReveal(); this.reviewBulk(); } else void this.recruitPull(count); };
    ui.onRevealClose = () => { this.stopReveal(); this.root.querySelector<HTMLButtonElement>('[data-action="pull-one"]')?.focus(); };
    void Promise.all([ui.ready, this.atlas.ready]).then(() => this.drawReveal());
    this.revealUi = ui; return ui;
  }
  private drawReveal(): void {
    const ui = this.revealUi, ctx = this.revealCanvas.getContext('2d'); if (!ui || !ctx || this.revealHost.hidden) return;
    ctx.imageSmoothingEnabled = false;
    ui.managementReducedMotion = this.reducedMotionValue;
    ui.drawRevealStage(ctx, this.snapshotValue ? ticketBalance(this.snapshotValue, this.ticket) : 0);
    window.cancelAnimationFrame(this.revealFrame);
    const reveal = ui.revealState();
    if (!reveal) return;
    if (reveal.done && !this.revealHost.querySelector('#recruit-result-description li')) this.updateRevealDescription(reveal.pulls);
    this.revealFrame = window.requestAnimationFrame(() => this.drawReveal());
  }
  private updateRevealDescription(pulls: RevealPull[]): void {
    const list = this.revealHost.querySelector<HTMLUListElement>('#recruit-result-description'); if (!list) return;
    list.innerHTML = pulls.map(pull => {
      const hero = CONFIG.heroes.find(value => value.id === pull.heroId), role = hero ? getPartyHeroDefinition(hero.id).role : 'unknown';
      const reward = pull.badge === 'shards' ? 'shards' : 'stone';
      const outcome = pull.badge === 'new' ? 'New hero' : `Duplicate, ${pullRewardText(reward, pull.rarity, pull.heroId)}`;
      return `<li>${esc(shortName(pull.heroId))}, ${esc(pull.rarity)}, ${esc(role)}, ${outcome}${pull.pity ? ', pity' : ''}</li>`;
    }).join('');
  }
  private stopReveal(): void {
    window.cancelAnimationFrame(this.revealFrame); this.revealFrame = 0;
    this.revealUi?.clearReveal();
    this.revealHost.hidden = true; this.root.classList.remove('reveal-active');
  }
  /** Idle frame 0 of the outlined sheet, cropped to its ink (§3), at an integer scale. */
  private portrait(heroId: string, scale: 1 | 2 | 3 | 4 | 5 = 1): string {
    const key = Object.entries(CONFIG.view.heroAssets).find(([id]) => id === heroId)?.[1];
    if (!key || !this.atlas) return '<span class="px-portrait px-portrait-empty"></span>';
    let entry = this.portraits.get(key);
    if (entry === undefined) { const canvas = this.atlas.portrait(key); entry = canvas ? `${canvas.toDataURL()}|${canvas.width}|${canvas.height}` : ''; if (canvas) this.portraits.set(key, entry); }
    const [url, w, h] = entry.split('|');
    return url ? `<img class="px-portrait" data-atlas-key="${esc(key)}" data-scale="${scale}" src="${url}" alt="" draggable="false" width="${Number(w) * scale}" height="${Number(h) * scale}" style="width:${Number(w) * scale}px;height:${Number(h) * scale}px">` : '<span class="px-portrait px-portrait-empty"></span>';
  }
  private portraitScale(heroId: string, width: number, height: number): 1 | 2 | 3 | 4 | 5 {
    const key = Object.entries(CONFIG.view.heroAssets).find(([id]) => id === heroId)?.[1], canvas = key && this.atlas?.portrait(key);
    if (!canvas) return 1;
    return Math.max(1, Math.min(5, Math.floor(Math.min(width / canvas.width, height / canvas.height)))) as 1 | 2 | 3 | 4 | 5;
  }
  private heroAvatar(heroId: string, size: number): string {
    const key = CONFIG.view.heroAssets[heroId as keyof typeof CONFIG.view.heroAssets];
    if (!key) return '';
    const cacheKey = `face:${key}`;
    let url = this.portraits.get(cacheKey);
    if (!url) {
      url = this.atlas?.heroFace(key)?.toDataURL();
      if (!url) return '';
      this.portraits.set(cacheKey, url);
    }
    return `<img class="px-portrait" src="${url}" alt="" draggable="false" width="${size}" height="${size}">`;
  }
  private onKey(event: KeyboardEvent): void {
    if (this.closed) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    const dialog = this.root.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog && event.key === 'Tab') {
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),[href],input:not(:disabled),[tabindex]:not([tabindex="-1"])')];
      if (controls.length) { const first = controls[0]!, last = controls.at(-1)!;
        if (event.shiftKey && (target === first || !dialog.contains(target))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (target === last || !dialog.contains(target))) { event.preventDefault(); first.focus(); }
      }
    }
    if (this.equipOpen && target?.closest('.loadout-owner') && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !(target && /^(INPUT|TEXTAREA)$/.test(target.tagName))) { event.preventDefault(); this.cycleEquipHero(event.key === 'ArrowRight' ? 1 : -1); return; }
    if (event.key === 'Escape' && this.bulkRevision !== null) { event.preventDefault(); this.bulkRevision = null; this.contentKey = ''; this.renderContent(); return; }
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if (this.lockedHeroId) {
        this.restoreFocusControl = 'locked-' + this.lockedHeroId;
        this.lockedHeroId = ''; this.contentKey = ''; this.renderContent(); return;
      }
      if (this.formationGesture) { this.cancelFormationGesture(); return; }
      if (this.tooltip.dismissEscape()) return;
      if (this.openDropdown) { const name = this.openDropdown; this.openDropdown = null; this.contentKey = ''; this.renderContent(); this.root.querySelector<HTMLElement>(`[data-dd-toggle="${CSS.escape(name)}"]`)?.focus(); return; }
      if (!this.revealHost.hidden) return; // PixelUI handles keys during a reveal; Esc after it is the sheet close below.
      if (this.altarPage) { this.handleAltarClick(this.altarReview ? 'cancel' : 'back'); return; }
      if (this.skillReview) {
        this.handleSkillClick('cancel');
        return;
      }
      if (this.evolveReview) { this.restoreFocusControl = this.evolveReview.returnFocus; this.evolveReview = null; this.contentKey = ''; this.renderContent(); return; }
      if (this.runeOpen) {
        if (this.runeResult) this.runeResult = undefined;
        else if (this.runePicker) this.runePicker = false;
        else if (this.runeEnhance) this.runeEnhance = false;
        else this.runeOpen = false;
        this.contentKey = ''; this.renderContent(); return;
      }
      if (this.equipOpen) {
        if (this.enhanceResult) { this.enhanceResult = undefined; this.contentKey = ''; this.renderContent(); return; }
        if (this.enhancePicker) { this.enhancePicker = false; this.contentKey = ''; this.renderContent(); return; }
        if (this.enhancePanel) { this.enhancePanel = false; this.contentKey = ''; this.renderContent(); return; }
        if (this.upgradeReview) {
          this.upgradeReview = null; this.restoreFocusControl = 'equip-upgrade'; this.contentKey = ''; this.renderContent();
        } else if (this.salvageReview) { this.salvageReview = ''; this.restoreFocusControl = 'equip-salvage'; this.contentKey = ''; this.renderContent(); }
        else this.leaveEquip();
        return;
      }
      if (this.bulkSalvageOpen) {
        this.bulkSalvageOpen = false; this.bulkSalvageIds = [];
        this.restoreFocusControl = 'stash-bulk-salvage';
        this.contentKey = ''; this.renderContent(); return;
      }
      if (this.stashSalvageReview) {
        this.stashSalvageReview = '';
        this.restoreFocusControl = 'stash-salvage';
        this.contentKey = ''; this.renderContent(); return;
      }
      this.close(); return;
    }
    if (target?.dataset.ddOption !== undefined || target?.dataset.ddToggle !== undefined && this.openDropdown === target.dataset.ddToggle) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
      event.preventDefault();
      const options = [...this.root.querySelectorAll<HTMLButtonElement>(`[data-dd-option="${CSS.escape(this.openDropdown ?? '')}"]`)];
      const index = options.indexOf(target as HTMLButtonElement), next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : Math.max(0, Math.min(options.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
      options[index < 0 && event.key === 'ArrowUp' ? options.length - 1 : next]?.focus(); return;
    }
    if (target?.dataset.ddToggle !== undefined && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); this.toggleDropdown(target.dataset.ddToggle, true); return; }
    if (target?.matches('.hero-card') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const cards = [...this.main.querySelectorAll<HTMLButtonElement>('.hero-card')];
      const index = cards.indexOf(target as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? cards.length - 1 : index + (event.key === 'ArrowRight' ? 1 : -1);
      cards[Math.max(0, Math.min(next, cards.length - 1))]?.focus();
      return;
    }
    if (target?.dataset.heroDetail !== undefined && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); this.heroDetailTab = adjacentTab(this.heroDetailTab, event.key);
      if (this.heroDetailTab !== 'evolve') this.evolveReview = null;
      if (this.heroDetailTab !== 'skills') this.skillReview = null;
      this.contentKey = ''; this.renderContent(); this.root.querySelector<HTMLElement>(`[data-hero-detail="${this.heroDetailTab}"]`)?.focus(); return;
    }
    const sliderNode = target?.closest<HTMLElement>('[data-slider]');
    if (sliderNode?.dataset.slider) {
      const name = sliderNode.dataset.slider, current = this.sliderValue(name);
      const next = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? current + VOLUME_STEP : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? current - VOLUME_STEP : event.key === 'Home' ? 0 : event.key === 'End' ? 1 : null;
      if (next === null) return;
      event.preventDefault(); this.setSlider(name, next, true);
    }
  }
  private onPointer(event: PointerEvent): void {
    if (this.closed) return;
    if (this.handleFormationPointer(event)) return;
    const node = event.type === 'pointerdown' ? (event.target instanceof Element ? event.target.closest<HTMLElement>('[data-slider]') : null) : this.dragging ? this.root.querySelector<HTMLElement>(`[data-slider="${CSS.escape(this.dragging.name)}"]`) : null;
    if (!node?.dataset.slider) return;
    if (event.type === 'pointerdown') { event.preventDefault(); node.focus(); this.dragging = { name: node.dataset.slider, pointerId: event.pointerId }; try { node.setPointerCapture(event.pointerId); } catch { /* synthetic pointers */ } }
    else if (this.dragging?.pointerId !== event.pointerId) return;
    const box = node.getBoundingClientRect(), value = (event.clientX - box.left - SLIDER.thumb[0]! / 2) / Math.max(1, box.width - SLIDER.thumb[0]!);
    if (event.type !== 'pointercancel') this.setSlider(node.dataset.slider, value, false);
    if (event.type === 'pointerup' || event.type === 'pointercancel') { this.dragging = null; this.contentKey = ''; this.renderContent(); }
  }
  private handleFormationPointer(event: PointerEvent): boolean {
    if (event.type === 'pointerdown') {
      if (this.tab !== 'formation' || this.formationPending || !event.isPrimary || event.button !== 0) return false;
      const target = event.target instanceof Element ? event.target : null;
      const touchGrip = event.pointerType === 'touch' ? document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-drag-grip]') : null;
      const source = (touchGrip ?? target)?.closest<HTMLElement>('[data-drag-hero]');
      if (!source) return false;
      if (event.pointerType === 'touch' && !touchGrip) return false;
      const state = this.snapshotValue; if (!state || !state.roster.some(hero => hero.id === source.dataset.dragHero)) return false;
      this.formationGesture = { pointerId: event.pointerId, heroId: source.dataset.dragHero!, sourceSlot: source.dataset.partySlot ?? null, startX: event.clientX, startY: event.clientY,
        revision: state.revision, partyIds: [...state.partyIds], started: false, target: null };
      return false;
    }
    const gesture = this.formationGesture; if (!gesture || gesture.pointerId !== event.pointerId) return false;
    if (event.type === 'pointercancel') { this.cancelFormationGesture(); return true; }
    if (event.type === 'pointermove') {
      if (!gesture.started && Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) >= 7) {
        gesture.started = true; this.tooltip.hide(); this.root.querySelector('.px-formation-view')?.classList.add('is-dragging');
        this.root.querySelector<HTMLElement>(`[data-drag-hero="${CSS.escape(gesture.heroId)}"]`)?.setAttribute('data-dragging', 'true');
        try { this.root.setPointerCapture(event.pointerId); } catch { /* synthetic event environments */ }
      }
      if (gesture.started) {
        event.preventDefault();
        const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-party-slot]') ?? null;
        gesture.target = hit && this.root.contains(hit) ? hit : null;
        this.root.querySelectorAll('[data-party-slot]').forEach(node => node.removeAttribute('data-drop-target'));
        gesture.target?.setAttribute('data-drop-target', 'true');
      }
      return gesture.started;
    }
    if (event.type === 'pointerup') {
      if (!gesture.started) { this.cancelFormationGesture(); return false; }
      event.preventDefault();
      const current = this.snapshotValue, slot = gesture.target?.dataset.partySlot;
      const targetSlot = slot === undefined ? -1 : Number(slot);
      const valid = current && this.tab === 'formation' && !this.closed
        && current.revision === gesture.revision && current.partyIds.length === gesture.partyIds.length && current.partyIds.every((id, i) => id === gesture.partyIds[i]);
      const next = valid && targetSlot >= 0 ? formationDrop(gesture.partyIds, current.roster.map(hero => hero.id), gesture.heroId, targetSlot) : null;
      this.armFormationClickSuppression(gesture);
      this.cancelFormationGesture();
      if (next && current) void this.submitFormation(next, gesture.revision);
      else if (!valid) { this.message = 'Formation changed while dragging. Try again.'; this.renderStatus(); }
      return true;
    }
    return false;
  }
  private cancelFormationGesture(): void {
    const gesture = this.formationGesture; if (!gesture) return;
    if (gesture.started) this.armFormationClickSuppression(gesture);
    this.formationGesture = null;
    this.root.querySelector('.px-formation-view')?.classList.remove('is-dragging');
    this.root.querySelectorAll('[data-dragging], [data-drop-target]').forEach(node => { node.removeAttribute('data-dragging'); node.removeAttribute('data-drop-target'); });
    try { if (this.root.hasPointerCapture(gesture.pointerId)) this.root.releasePointerCapture(gesture.pointerId); } catch { /* capture may already be gone */ }
    this.tooltip.hide();
    if (this.deferredFormationRender) { this.deferredFormationRender = false; this.contentKey = ''; this.renderContent(); }
  }
  private armFormationClickSuppression(gesture: FormationGesture): void {
    if (this.suppressFormationClick) window.clearTimeout(this.suppressFormationClick.timer);
    const suppression = { pointerId: gesture.pointerId, heroId: gesture.heroId, sourceSlot: gesture.sourceSlot, timer: 0 };
    suppression.timer = window.setTimeout(() => { if (this.suppressFormationClick === suppression) this.suppressFormationClick = null; }, 0);
    this.suppressFormationClick = suppression;
  }
  private async submitFormation(ids: string[], revision: number): Promise<void> {
    if (this.formationPending) return;
    this.formationPending = true; this.message = 'Formation update pending…'; this.renderStatus();
    try {
      const reply = await this.command({ type: 'party', heroIds: ids }, revision);
      if (reply?.accepted && !this.closed) this.message = 'Formation updated for the next encounter.';
      else if (reply && !this.closed) this.message = reply.reason ?? 'Formation was not changed.';
    } finally {
      this.formationPending = false;
      if (!this.closed) { this.contentKey = ''; this.renderContent(); this.renderStatus(); }
    }
  }
  private sliderValue(name: string): number {
    if (name === 'master') return this.audioValue.volume;
    const bus = name === 'music' || name === 'sfx' || name === 'ui' ? name : 'sfx';
    return this.audioValue.buses?.[bus] ?? BUS_DEFAULTS[bus];
  }
  /** Sliders: master = volume, music/sfx/ui = the audio bus levels (Game Lead answer 2). Updates the DOM in place while dragging. */
  private setSlider(name: string, raw: number, rerender: boolean): void {
    const value = step(raw);
    if (name === 'master') this.audioValue = { ...this.audioValue, volume: value };
    else if (name === 'music' || name === 'sfx' || name === 'ui') this.audioValue = { ...this.audioValue, buses: { music: this.sliderValue('music'), sfx: this.sliderValue('sfx'), ui: this.sliderValue('ui'), [name]: value } };
    void this.settingRequest(this.client.setAudio(this.audioValue));
    const node = this.root.querySelector<HTMLElement>(`[data-slider="${CSS.escape(name)}"]`);
    if (node) {
      const width = node.clientWidth || 280, thumb = Math.round(value * (width - SLIDER.thumb[0]!)), pct = Math.round(value * 100);
      node.setAttribute('aria-valuenow', String(pct)); node.setAttribute('aria-valuetext', `${pct}%`);
      node.querySelector<HTMLElement>('.px-thumb')?.style.setProperty('left', `${thumb}px`); node.querySelector<HTMLElement>('.px-fill')?.style.setProperty('width', `${thumb + 4}px`);
      const readout = node.parentElement?.querySelector('.px-pct'); if (readout) readout.textContent = `${pct}%`;
    }
    if (rerender) { this.contentKey = ''; this.renderContent(); }
  }
  private toggleDropdown(name: string, focusSelected = false): void {
    this.openDropdown = this.openDropdown === name ? null : name; this.contentKey = ''; this.renderContent();
    if (this.openDropdown && focusSelected) (this.root.querySelector<HTMLElement>(`[data-dd-option="${CSS.escape(name)}"][aria-selected="true"]`) ?? this.root.querySelector<HTMLElement>(`[data-dd-option="${CSS.escape(name)}"]`))?.focus();
  }
  private onClick(event: Event): void {
    if (this.closed) return;
    const target = event.target; if (!(target instanceof Element)) return;
    const pointerClick = event instanceof PointerEvent ? event : null, suppressed = this.suppressFormationClick;
    if (pointerClick && suppressed && pointerClick.pointerId === suppressed.pointerId && pointerClick.detail > 0
      && (target.closest('[data-drag-hero]')?.getAttribute('data-drag-hero') === suppressed.heroId
        || suppressed.sourceSlot !== null && target.closest('[data-party-slot]')?.getAttribute('data-party-slot') === suppressed.sourceSlot)) {
      window.clearTimeout(suppressed.timer); this.suppressFormationClick = null; event.preventDefault(); event.stopPropagation(); return;
    }
    const button = target.closest<HTMLButtonElement>('button');
    const state = this.snapshotValue;
    const equipTarget = target.closest<HTMLElement>('[data-equip-slot]');
    if (equipTarget?.dataset.equipSlot && this.tab === 'formation' && !this.equipOpen) {
      const slot = equipTarget.dataset.equipSlot as 'weapon' | 'armor' | 'charm', heroId = equipTarget.closest<HTMLElement>('[data-drag-hero]')?.dataset.dragHero;
      if (heroId && state) { this.equipReturnFocusControl = (equipTarget as HTMLElement).dataset.control ?? ''; this.openEquip(heroId, slot, 'formation'); }
      return;
    }
    if (this.openDropdown && !target.closest('.px-dd')) { this.openDropdown = null; this.contentKey = ''; this.renderContent(); }
    if (!button || !state || button.disabled) return;
    const action = button.dataset.action;
    if (action === 'abilities') {
      this.showAbilities = !this.showAbilities; this.contentKey = ''; this.renderContent(); return;
    }
    if (action === 'confirm-upgrade' || action === 'cancel-upgrade') {
      const review = this.upgradeReview;
      this.upgradeReview = null; this.restoreFocusControl = 'equip-upgrade';
      this.contentKey = ''; this.renderContent();
      if (review && action === 'confirm-upgrade') void this.command({ type:'upgrade', gearId:review.item.id }, review.revision);
      return;
    }
    if (action === 'hero-release') {
      this.altarHero = this.selectedHero; this.altarFilter = 'all'; this.tab = 'recruit';
      this.handleAltarClick('release'); this.renderNav(); return;
    }
    if (button.dataset.goal !== undefined) { this.jumpToGoal(); return; }
    if (button.dataset.skip) {
      void this.command({ type: 'skipGuide', step: state.quests.step, all: button.dataset.skip === 'all' }); return;
    }
    if (button.dataset.questGroup) {
      this.questGroup = button.dataset.questGroup as QuestGroup; this.contentKey = ''; this.renderContent(); return;
    }
    if (button.dataset.claim) {
      void this.command({ type: 'claimQuest', id: button.dataset.claim, day: state.quests.day }); return;
    }
    if (button.dataset.ticket) {
      this.ticket = button.dataset.ticket as TicketType; this.bulkRevision = null; this.contentKey = ''; this.renderContent(); return;
    }
    if (action === 'bulk-cancel' || action === 'bulk-confirm') {
      const revision = this.bulkRevision; this.bulkRevision = null;
      this.restoreFocusControl = 'pull-ten';
      this.contentKey = ''; this.renderContent();
      if (action === 'bulk-confirm' && revision !== null) void this.recruitPull(10, revision);
      return;
    }
    if (button.dataset.altarControl) { this.handleAltarClick(button.dataset.altarControl, button.dataset.value); return; }
    if (button.dataset.skillControl) { this.handleSkillClick(button.dataset.skillControl); return; }
    if (button.dataset.progressionControl) {
      const control = button.dataset.progressionControl, hero = state.roster.find(h => h.id === this.selectedHero);
      if (!hero) return;
      if (control === 'feed') { void this.command({ type: 'feedRations', heroId: hero.id, mode: 'one', size: button.dataset.value as 'basic' | 'fine' | 'rich' }); return; }
      if (control === 'next' || control === 'cap') { void this.command({ type: 'feedRations', heroId: hero.id, mode: control }); return; }
      if (control === 'review') {
        this.skillReview = null;
        this.evolveReview = { action: { type: 'evolveHero', heroId: hero.id, rank: hero.evolve + 1 }, revision: state.revision, returnFocus: 'evolve-stone' };
        this.restoreFocusControl = 'evolve-cancel';
        this.contentKey = ''; this.renderContent(); return;
      }
      if (control === 'cancel' && this.evolveReview) { this.restoreFocusControl = this.evolveReview.returnFocus; this.evolveReview = null; this.contentKey = ''; this.renderContent(); return; }
      if (control === 'pay' && this.evolveReview) { const { action, revision } = this.evolveReview; this.evolveReview = null; this.restoreFocusControl = 'open-evolve'; this.contentKey = ''; this.renderContent(); void this.command(action, revision); return; }
      return;
    }
    if (button.dataset.openHero) { this.enterHeroes(); this.detailsReturnFocusControl = button.dataset.control ?? ''; this.restoreFocusControl = 'open-' + this.heroDetailTab; this.detailsOpener = this.tab === 'formation' ? 'formation' : 'heroes'; this.selectedHero = button.dataset.openHero; this.tab = 'heroes'; this.contentKey = ''; this.renderNav(); this.renderContent(); return; }
    if (button.dataset.runeSlot) { this.runeSlot = Number(button.dataset.runeSlot) as RuneSlot; this.runeOpen = true; this.runeFilter = 'all'; this.runeItem = ''; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.runeSelect) { this.runeSlot = Number(button.dataset.runeSelect) as RuneSlot; this.runeItem = ''; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.runeFilter) { this.runeFilter = button.dataset.runeFilter; this.runeItem = ''; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.runeItem) { this.runeItem = button.dataset.runeItem; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'rune-close') { this.runeOpen = false; this.runeEnhance = false; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'rune-best') { void this.command({ type: 'useBestRunes', heroId: this.selectedHero }); return; }
    if (action === 'rune-unequip-all') { void this.command({ type: 'unequipAllRunes', heroId: this.selectedHero }); return; }
    if (action === 'rune-equip' && this.runeItem) { void this.command({ type: 'equipRune', heroId: this.selectedHero, runeId: this.runeItem as RuneId }); return; }
    if (action === 'rune-remove') { void this.command({ type: 'unequipRune', heroId: this.selectedHero, slot: this.runeSlot }); return; }
    if (action === 'rune-lock' && this.runeItem) { const rune = state.runes.find(value => value.id === this.runeItem); if (rune) void this.command({ type: 'lockRune', runeId: rune.id, locked: !rune.locked }); return; }
    if (action === 'rune-salvage' && this.runeItem) { void this.command({ type: 'salvageRune', runeId: this.runeItem as RuneId }); this.runeItem = ''; return; }
    if (action === 'rune-enhance-open') { this.runeEnhance = true; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'rune-enhance-back') { this.runeEnhance = false; this.runePicker = false; this.runeResult = undefined; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'rune-enhance-one' && this.runeItem) { void this.command({ type: 'enhanceRune', runeId: this.runeItem as RuneId }); return; }
    if (action === 'rune-picker') { const rune = state.runes.find(value => value.id === this.runeItem); this.runeTarget = ENHANCE_TARGETS.find(level => level > (rune?.level ?? 0)) ?? 15; this.runePicker = true; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'rune-target') { this.runeTarget = Number(button.dataset.value); this.contentKey = ''; this.renderContent(); return; }
    if (action === 'rune-cancel') { this.runePicker = false; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'rune-auto' && this.runeItem) { void this.command({ type: 'autoEnhanceRune', runeId: this.runeItem as RuneId, target: this.runeTarget as 3 | 6 | 9 | 12 | 15 }); return; }
    if (action === 'rune-result-close') { this.runeResult = undefined; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.equipBack !== undefined) { this.leaveEquip(); return; }
    if (action === 'enhance-back') { this.enhancePanel = false; this.enhancePicker = false; this.enhanceResult = undefined; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'enhance-one' && this.equipItem) { void this.command({ type: 'upgrade', gearId: this.equipItem as GearItem['id'] }); return; }
    if (action === 'enhance-picker') { const item = state.inventory.find(value => value.id === this.equipItem); this.enhanceTarget = ENHANCE_TARGETS.find(level => level > (item?.level ?? 0)) ?? 15; this.enhancePicker = true; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'enhance-target') { this.enhanceTarget = Number(button.dataset.value); this.contentKey = ''; this.renderContent(); return; }
    if (action === 'enhance-cancel') { this.enhancePicker = false; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'enhance-auto' && this.equipItem) { void this.command({ type: 'autoEnhance', gearId: this.equipItem as GearItem['id'], target: this.enhanceTarget as 3 | 6 | 9 | 12 | 15 }); return; }
    if (action === 'enhance-result-close') { this.enhanceResult = undefined; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'quick-equip' && this.selectedHero) { void this.command({ type: 'quickEquip', heroId: this.selectedHero }); return; }
    if (action === 'unequip-all' && this.selectedHero) { void this.command({ type: 'unequipAll', heroId: this.selectedHero }); return; }
    if (button.dataset.equipSlot) {
      this.equipReturnFocusControl = this.equipOpen ? this.equipReturnFocusControl : button.dataset.control ?? '';
      this.openEquip(this.selectedHero, button.dataset.equipSlot as EquipSlot, this.equipOpen ? this.equipOpener : 'gear');
      return;
    }
    if (button.dataset.equipItem) { this.selectEquipItem(button.dataset.equipItem); return; }
    if (button.dataset.equipFilter) { this.equipFilter = button.dataset.equipFilter; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'unequip' && this.equipItem) {
      void this.command({ type: 'unequip', heroId: this.selectedHero, gearId: this.equipItem as GameState['inventory'][number]['id'] }); return;
    }
    if (action === 'salvage' || action === 'cancel-salvage') {
      this.salvageRevision = state.revision;
      this.salvageReview = action === 'salvage' ? this.equipItem : '';
      this.restoreFocusControl = this.salvageReview ? 'salvage-cancel' : 'equip-salvage';
      this.contentKey = ''; this.renderContent(); return;
    }
    if (action === 'confirm-salvage' && this.salvageReview && this.salvageReview === this.equipItem) {
      this.salvageReview = '';
      void this.command({ type: 'salvage', gearId: this.equipItem as GameState['inventory'][number]['id'] }, this.salvageRevision); return;
    }
    if (button.dataset.equipLock !== undefined && this.equipItem) { void this.command({ type:'lock', gearId:this.equipItem as GameState['inventory'][number]['id'], locked:button.dataset.equipLock !== 'true' }); return; }
    if (button.dataset.gearPage === 'loadouts' || button.dataset.gearPage === 'stash' || button.dataset.gearPage === 'upgrades') { this.gearPage = button.dataset.gearPage; this.resetGearSubstate(); this.tab = 'heroes'; this.contentKey = ''; this.renderContent(); return; }
    if (action === 'open-bulk-salvage') {
      this.stashSalvageReview = '';
      this.bulkSalvagePreset = 'common';
      this.bulkSalvageLevelZeroOnly = true;
      this.bulkSalvageOpen = true;
      this.refreshBulkSalvagePin(state);
      this.restoreFocusControl = 'bulk-salvage-cancel';
      this.contentKey = ''; this.renderContent(); return;
    }
    if (button.dataset.bulkPreset === 'common' || button.dataset.bulkPreset === 'rare' || button.dataset.bulkPreset === 'epic') {
      this.bulkSalvagePreset = button.dataset.bulkPreset;
      this.refreshBulkSalvagePin(state);
      this.contentKey = ''; this.renderContent(); return;
    }
    if (action === 'bulk-salvage-lv0') {
      this.bulkSalvageLevelZeroOnly = !this.bulkSalvageLevelZeroOnly;
      this.refreshBulkSalvagePin(state);
      this.contentKey = ''; this.renderContent(); return;
    }
    if (action === 'bulk-salvage-cancel') {
      this.bulkSalvageOpen = false; this.bulkSalvageIds = [];
      this.restoreFocusControl = 'stash-bulk-salvage';
      this.contentKey = ''; this.renderContent(); return;
    }
    if (action === 'bulk-salvage-confirm') {
      const preview = this.bulkSalvagePreview(state);
      const gearIds = preview.items.map(item => item.id);
      if (!gearIds.length) return;
      const revision = this.bulkSalvageRevision;
      const levelZeroOnly = this.bulkSalvageLevelZeroOnly;
      const nextId = this.nextStashSelection(state, new Set(gearIds));
      this.bulkSalvageOpen = false; this.bulkSalvageIds = [];
      this.restoreFocusControl = nextId ? `gear-${nextId}` : 'back-gear';
      this.contentKey = ''; this.renderContent();
      void this.command({ type: 'salvageMany', gearIds, levelZeroOnly }, revision).then(reply => {
        if (reply?.accepted && !this.closed) {
          this.selectedGear = nextId;
          this.restoreFocusControl = nextId ? `gear-${nextId}` : 'back-gear';
          this.contentKey = ''; this.renderContent();
        }
      });
      return;
    }
    if (action === 'stash-salvage' || action === 'stash-salvage-cancel') {
      this.stashSalvageRevision = state.revision;
      this.stashSalvageReview = action === 'stash-salvage' ? this.selectedGear : '';
      this.restoreFocusControl = this.stashSalvageReview ? 'stash-salvage-cancel' : 'stash-salvage';
      this.contentKey = ''; this.renderContent(); return;
    }
    if (action === 'stash-salvage-confirm' && this.stashSalvageReview && this.stashSalvageReview === this.selectedGear) {
      const gearId = this.selectedGear as GearItem['id'];
      const revision = this.stashSalvageRevision;
      const nextId = this.nextStashSelection(state, new Set([gearId]));
      this.stashSalvageReview = '';
      this.restoreFocusControl = nextId ? `gear-${nextId}` : 'back-gear';
      this.contentKey = ''; this.renderContent();
      void this.command({ type: 'salvage', gearId }, revision).then(reply => {
        if (reply?.accepted && !this.closed) {
          this.selectedGear = nextId;
          this.restoreFocusControl = nextId ? `gear-${nextId}` : 'back-gear';
          this.contentKey = ''; this.renderContent();
        }
      });
      return;
    }
    if (button.dataset.tab && TABS.includes(button.dataset.tab as Tab)) {
      this.bulkRevision = null;
      if (button.dataset.tab === 'quests' && guideSteps[state.quests.step] === 'journal') void this.command({ type: 'openQuests' });
      this.skillReview = null; this.evolveReview = null; this.equipOpen = false; this.loadoutItemOpen = false; this.tab = button.dataset.tab as Tab; if (this.tab === 'heroes') this.enterHeroes(); this.lockedHeroId = ''; this.stopReveal(); this.contentKey = ''; this.renderContent(); this.renderNav(); return; }
    if (button.dataset.lockedHero) { this.lockedHeroId = button.dataset.lockedHero; this.tab = 'heroes'; this.restoreFocusControl = 'howto-recruit'; this.contentKey = ''; this.renderContent(); this.renderNav(); return; }
    if (button.dataset.pushBack) { this.lockedHeroId = ''; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.goRecruit) { this.ticket = button.dataset.goRecruit as TicketType; this.altarPage = null; this.lockedHeroId = ''; this.tab = 'recruit'; this.contentKey = ''; this.renderContent(); this.renderNav(); return; }
    if (button.dataset.hallPage) {
      const page = button.dataset.hallPage;
      if (page === 'overview' || page === 'campaign') this.stagePage = page;
      else if (page === 'embers' || page === 'hexes') {
        this.stagePage = page;
        this.hallFloor = state.progress.kind === 'HALL' && state.progress.hall === page
          ? state.progress.floor : Math.max(1, unlockedFloors(state, page));
      }
      this.contentKey = ''; this.renderContent(); return;
    }
    if (button.dataset.hallFloor) {
      this.hallFloor = Number(button.dataset.hallFloor); this.contentKey = ''; this.renderContent(); return;
    }
    if (action === 'pin-hall' && (this.stagePage === 'embers' || this.stagePage === 'hexes')) {
      void this.command({ type: 'pinHall', hall: this.stagePage, floor: this.hallFloor }); return;
    }
    if (action === 'unpin-hall') { void this.command({ type: 'unpinHall' }); return; }
    if (button.dataset.chapter) { this.stageChapter = Number(button.dataset.chapter) === 2 ? 2 : 1; this.stageSelection = (this.stageChapter - 1) * 10 + 1; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.stageNode) { this.stageSelection = Number(button.dataset.stageNode); this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.helpToggle !== undefined) { this.tooltip.toggle(button); return; }
    if (button.dataset.detailsOpen !== undefined) { this.detailsReturnFocusControl = button.dataset.control ?? ''; this.restoreFocusControl = this.detailsReturnFocusControl; this.detailsOpener = 'heroes'; if (button.dataset.hero) this.selectedHero = button.dataset.hero; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.detailsClose !== undefined) { this.tab = this.detailsOpener; this.restoreFocusControl = this.detailsReturnFocusControl; this.renderNav(); this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.loadoutClose !== undefined) { this.loadoutItemOpen = false; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.loadoutSlot) {
      const slot = button.dataset.loadoutSlot as EquipSlot;
      this.equipReturnFocusControl = button.dataset.control ?? '';
      this.openEquip(this.selectedHero, slot, 'heroes'); return;
    }
    if (button.dataset.loadoutGear) {
      this.selectedGear = button.dataset.loadoutGear; this.loadoutItemOpen = true; this.contentKey = ''; this.renderContent(); return;
    }
    if (button.dataset.ddToggle) { this.toggleDropdown(button.dataset.ddToggle, (event as MouseEvent).detail === 0); return; }
    if (button.dataset.ddOption) { const name = button.dataset.ddOption; this.openDropdown = null; this.choose(name, button.dataset.value ?? ''); this.root.querySelector<HTMLElement>(`[data-dd-toggle="${CSS.escape(name)}"]`)?.focus(); return; }
    if (button.dataset.hero && this.tab === 'formation') {
      const heroId = button.dataset.hero;
      if (this.formationPending) return;
      const ids = formationDrop(state.partyIds, state.roster.map(hero => hero.id), heroId, this.selectedPartySlot);
      if (ids) void this.submitFormation(ids, state.revision);
      else { this.selectedHero = heroId; this.contentKey = ''; this.renderContent(); }
      return;
    }
    if (button.dataset.hero) { if (button.dataset.hero !== this.selectedHero) { this.evolveReview = null; this.skillReview = null; } this.selectedHero = button.dataset.hero; this.loadoutItemOpen = false; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.partyWorkspace === 'heroes' || button.dataset.partyWorkspace === 'formation') { this.cancelFormationGesture(); this.partyWorkspace = button.dataset.partyWorkspace; this.tab = button.dataset.partyWorkspace; if (this.tab === 'heroes') this.enterHeroes(); this.contentKey = ''; this.renderContent(); this.renderNav(); return; }
    if (button.dataset.heroDetail && isHeroTab(button.dataset.heroDetail)) { if (button.dataset.heroDetail === 'evolve' && guideSteps[state.quests.step] === 'evolve') void this.command({ type: 'openEvolve' }); this.heroDetailTab = button.dataset.heroDetail; if (this.heroDetailTab !== 'evolve') this.evolveReview = null; if (this.heroDetailTab !== 'skills') this.skillReview = null; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.partySlot !== undefined) { const index = Number(button.dataset.partySlot); this.selectedPartySlot = index === 1 || index === 2 ? index : 0; this.contentKey = ''; this.renderContent(); return; }
    if (button.dataset.assign) { if (this.formationPending) return; const ids = formationDrop(state.partyIds, state.roster.map(hero => hero.id), button.dataset.assign, this.selectedPartySlot); if (ids) void this.submitFormation(ids, state.revision); else { this.message = 'Choose a different owned hero for that slot.'; this.renderStatus(); } return; }
    if (button.dataset.lockHero) { void this.command({ type: 'lockHero', heroId: button.dataset.lockHero, locked: button.dataset.locked !== 'true' }); return; }
    if (action === 'manage-item') {
      const item = state.inventory.find(value => value.id === this.selectedGear);
      if (item) {
        this.equipReturnFocusControl = button.dataset.control ?? '';
        this.openEquip(this.selectedHero, item.slot, 'gear', item.id);
      }
      return;
    }
    if (button.dataset.gearLock !== undefined && this.selectedGear) {
      void this.command({ type: 'lock', gearId: this.selectedGear as GearItem['id'], locked: button.dataset.gearLock !== 'true' }); return;
    }
    if (button.dataset.gear) {
      if (this.selectedGear !== button.dataset.gear) {
        this.stashSalvageReview = '';
        if (this.upgradesEnhanceFeedback?.gearId !== button.dataset.gear) this.upgradesEnhanceFeedback = null;
      }
      this.selectedGear = button.dataset.gear; this.contentKey = ''; this.renderContent(); return;
    }
    if (button.dataset.zoom && this.compactPrefs) { this.compactPrefs = { ...this.compactPrefs, zoom: button.dataset.zoom === '2' ? 2 : 1 }; void this.settingRequest(this.client.setCompactPrefs(this.compactPrefs)); this.contentKey = ''; this.renderContent(); return; }
    if (action === 'pull-one') void this.recruitPull(1);
    else if (action === 'pull-ten') this.reviewBulk();
    else if (action === 'auto-party') void this.command({ type: 'autoParty', preset: state.partyPreset ?? 'balanced' });
    else if (action === 'auto-equip') void this.command({ type: 'autoEquip' });
    else if (action === 'choose-0' || action === 'choose-1') void this.command({ type: 'chooseChest', keep: action === 'choose-0' ? 0 : 1 });
    else if (action === 'speed') { const next = state.speed === 3 ? 1 : state.speed === 2 ? 3 : 2; this.client.cue?.('ui_click'); void this.command({ type: 'setSpeed', speed: next }); }
    else if (action === 'retry' && !this.campaignPending) { this.campaignPending = true; this.renderHeader(); void this.command({ type: 'retry' }); }
    else if (action === 'upgrade-inline' && this.selectedGear) {
      void this.command({ type: 'upgrade', gearId: this.selectedGear as GearItem['id'] });
    }
    else if ((action === 'upgrade' || action === 'upgrade-details') && this.selectedGear) {
      const item = state.inventory.find(value => value.id === this.selectedGear);
      if (item) {
        this.equipReturnFocusControl = button.dataset.control ?? '';
        this.openEquip(this.ownerOf(state, item.id)?.id ?? this.selectedHero, item.slot, 'gear', item.id);
        this.enhancePanel = true; this.contentKey = ''; this.renderContent();
      }
    }
    else if (action === 'equip-selected' && this.equipItem && this.selectedHero) void this.command({ type:'equip', heroId:this.selectedHero, gearId:this.equipItem as GameState['inventory'][number]['id'] });
    else if (action === 'equip-upgrade' && this.equipItem) { this.enhancePanel = true; this.enhanceFeedback = ''; this.contentKey = ''; this.renderContent(); }
    else if (action === 'pause') { const generation = this.generation; void this.settingRequest(this.client.pause(!state.paused).then(() => this.refresh(generation))); }
    else if (action === 'mute') { this.audioValue = { ...this.audioValue, muted: !this.audioValue.muted }; void this.settingRequest(this.client.setAudio(this.audioValue)); this.contentKey = ''; this.renderContent(); }
    else if (action === 'reduced-motion') { this.reducedMotionValue = !this.reducedMotionValue; this.syncAnimationClock(); void this.settingRequest(this.client.setReducedMotion(this.reducedMotionValue)); this.contentKey = ''; this.renderContent(); }
    else if (action === 'reset-size' && this.compactPrefs) { this.compactPrefs = { ...this.compactPrefs, sourceWidth: 640, sourceHeight: 160 }; void this.settingRequest(this.client.setCompactPrefs(this.compactPrefs)); this.contentKey = ''; this.renderContent(); }
  }
  /** Dropdown commits: filters and selections re-render; the preset applies at once (as the old select did). */
  private choose(name: string, value: string): void {
    if (name === 'equip-filter') {
      this.equipFilter = value;
      this.selectEquipItem('');
      return;
    }
    if (name === 'equip-hero') {
      this.openEquip(value, this.equipSlot, this.equipOpener, this.equipItem);
      return;
    }
    if (name === 'slot') this.slotFilter = value;
    else if (name === 'rarity') this.rarityFilter = value;
    else if (name === 'owner') this.ownerFilter = value;
    else if (name === 'stash-sort') this.stashSort = value as StashSort;
    else if (name === 'upgrades-sort') this.upgradesSort = value as UpgradesSort;
    else if (name === 'altar-rarity') this.altarFilter = value;
    else if (name === 'hero-role') this.heroRoleFilter = value;
    else if (name === 'hero-rarity') this.heroRarityFilter = value;
    else if (name === 'party-preset') { if (value === 'balanced' || value === 'fastFarm' || value === 'bossSustain') void this.command({ type: 'autoParty', preset: value }); this.contentKey = ''; this.renderContent(); return; }
    else if (name === 'placement' && this.compactPrefs) {
      this.compactPrefs = { ...this.compactPrefs, placement: value === 'snapped' ? 'snapped' : 'free', ...(value === 'snapped' ? { snapEdge: 'bottom' as const } : {}) };
      if (value !== 'snapped') delete this.compactPrefs.snapEdge; void this.settingRequest(this.client.setCompactPrefs(this.compactPrefs));
    }
    this.contentKey = ''; this.renderContent();
  }
  /** Pixel dropdown (§4): 9-slice button with the value and a caret; the open list is a 9-slice panel of 20 px rows. */
  private dropdown(name: string, label: string, options: readonly Choice[], current: string, width: number, attrs = ''): string {
    const open = this.openDropdown === name, value = options.find(option => option.value === current) ?? options[0];
    const valueHtml = (option: Choice | undefined) => option?.rarity ? rarityText(option.rarity, option.label) : esc(option?.label ?? '');
    return `<div class="px-dd${open ? ' px-dd-open' : ''}" data-dropdown="${esc(name)}" data-value="${esc(value?.value ?? '')}" style="width:${width}px" ${attrs}>`
      + `<button type="button" class="px-btn px-dd-button" ${control(`dd-${name}`)} data-dd-toggle="${esc(name)}" aria-haspopup="listbox" aria-expanded="${open}" aria-label="${esc(label)}: ${esc(value?.label ?? '')}"><span class="px-btn-label">${valueHtml(value)}</span><span class="px-dd-caret" aria-hidden="true">v</span></button>`
      + (open ? `<div class="px-dd-list" role="listbox" aria-label="${esc(label)}">${options.map(option => `<button type="button" class="px-dd-option" role="option" data-dd-option="${esc(name)}" data-value="${esc(option.value)}" ${control(`dd-${name}-${option.value}`)} aria-selected="${option.value === current}">${valueHtml(option)}</button>`).join('')}</div>` : '')
      + '</div>';
  }
  private renderContent(): void {
    const state = this.snapshotValue; if (!state || this.closed) return;
    if (this.evolveReview && !state.roster.some(hero => hero.id === this.evolveReview?.action.heroId)) this.evolveReview = null;
    const evolveToken = this.evolveReview ? `${this.evolveReview.action.heroId}:${this.evolveReview.action.rank}` : '';
    const upgradesFeedbackToken = this.upgradesEnhanceFeedback ? `${this.upgradesEnhanceFeedback.gearId}:${this.upgradesEnhanceFeedback.success}:${this.upgradesEnhanceFeedback.from}:${this.upgradesEnhanceFeedback.to}:${this.upgradesEnhanceFeedback.cost}` : '';
    const signature = `${this.root.dataset.preset}:${this.tab}:${this.gearPage}:${this.contentSignature(state)}:${this.selectedHero}:${this.selectedGear}:${this.selectedPartySlot}:${this.partyWorkspace}:${this.heroDetailTab}:${evolveToken}:${this.equipOpen}:${this.equipSlot}:${this.equipItem}:${this.enhancePanel}:${this.enhancePicker}:${this.enhanceTarget}:${this.enhanceResult?.attempts}:${this.enhanceFeedback}:${this.runeOpen}:${this.runeSlot}:${this.runeItem}:${this.runeFilter}:${this.runeEnhance}:${this.runePicker}:${this.runeTarget}:${this.runeResult?.attempts}:${this.runeNote}:${this.loadoutItemOpen}:${this.slotFilter}:${this.rarityFilter}:${this.ownerFilter}:${this.stashSort}:${this.stashSalvageReview}:${this.bulkSalvageOpen}:${this.bulkSalvagePreset}:${this.bulkSalvageLevelZeroOnly}:${this.bulkSalvageIds.join(',')}:${this.upgradesSort}:${upgradesFeedbackToken}:${this.heroRoleFilter}:${this.heroRarityFilter}:${this.openDropdown}:${JSON.stringify(this.audioValue)}:${JSON.stringify(this.compactPrefs)}:${!!this.comparison}:${this.portraits.size}`;
    if (signature === this.contentKey || this.rosterPanning()) return;
    if (this.formationGesture) { this.deferredFormationRender = true; return; }
    this.tooltip.hide();
    const active = document.activeElement, hadContentFocus = active instanceof HTMLElement && (this.main.contains(active) || this.footer.contains(active)), focusId = this.restoreFocusControl || (hadContentFocus ? active.dataset.control ?? '' : ''); this.restoreFocusControl = '';
    const scroll = [...this.main.querySelectorAll<HTMLElement>('[data-scroll]')].map(node => [node.dataset.scroll, node.scrollTop, node.scrollLeft] as const);
    if (this.skillReview && !state.roster.some(h => h.id === this.skillReview?.action.heroId)) this.skillReview = null;
    this.contentKey = signature; this.root.dataset.view = this.tab;
    this.main.dataset.view = this.equipOpen ? 'equip' : this.altarPage && this.tab === 'recruit' ? 'altar' : this.tab;
    if (this.equipOpen && this.enhancePanel && !state.inventory.some(item => item.id === this.equipItem)) this.enhancePanel = false;
    if (this.runeOpen && this.runeEnhance && !state.runes.some(rune => rune.id === this.runeItem)) this.runeEnhance = false;
    const equipHero = this.equipOpen && state.roster.find(hero => hero.id === this.selectedHero);
    const runeHero = this.runeOpen && state.roster.find(hero => hero.id === this.selectedHero);
    if (runeHero && !this.runeEnhance) {
      this.renderRuneDrawer(state, runeHero);
      if (this.footer.firstChild) this.footer.replaceChildren();
    } else if (equipHero && !this.enhancePanel) {
      this.renderEquipDrawer(state, equipHero);
      if (this.footer.firstChild) this.footer.replaceChildren();
    } else {
      const [body, foot] = this.runeOpen ? (this.runeEnhance ? this.runeEnhanceScreen(state) : ['<p>Hero unavailable.</p>', '']) : this.equipOpen ? (equipHero ? this.enhanceScreen(state, equipHero) : ['<p>No owned heroes.</p>', '']) : this.lockedHeroId ? this.lockedHero(state) : this.tab === 'home' ? this.home(state) : this.tab === 'heroes' && this.gearPage !== 'loadouts' ? (this.gearPage === 'stash' ? this.stash(state) : this.upgrades(state)) : this.tab === 'heroes' || this.tab === 'formation' ? (this.partyWorkspace = this.tab === 'formation' ? 'formation' : 'heroes', this.party(state)) : this.tab === 'recruit' ? (this.altarPage ? this.altarScreen(state) : this.recruit(state)) : this.tab === 'stages' ? this.stages(state) : this.tab === 'quests' ? this.quests(state) : this.settings(state);
      this.main.innerHTML = body; this.footer.innerHTML = foot;
    }
    for (const [key, top, left] of scroll) { const node = this.main.querySelector<HTMLElement>(`[data-scroll="${key}"]`); if (node) { node.scrollTop = top; node.scrollLeft = left; } }
    const strip = this.main.querySelector<HTMLElement>('.hero-strip');
    if (strip) {
      if (!scroll.some(([key]) => key === 'hero-strip')) {
        strip.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      syncRosterRail(strip);
    }
    this.renderGuide();
    this.renderStatus();
    const focusTarget = focusId ? this.root.querySelector<HTMLElement>(`[data-control="${CSS.escape(focusId)}"]`) : null;
    if (focusTarget) focusTarget.focus({ preventScroll: true }); else if (hadContentFocus && !active.isConnected) this.main.querySelector<HTMLElement>('button:not(:disabled),[tabindex="0"]')?.focus({ preventScroll: true });
    if (this.evolveReview || this.skillReview || this.bulkSalvageOpen) {
      const dialog = this.main.querySelector<HTMLElement>('[role="dialog"]');
      if (dialog && !dialog.contains(document.activeElement)) dialog.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    }
    if (this.equipOpen || this.runeOpen) {
      const dialog = this.main.querySelector<HTMLElement>('[role="dialog"]');
      if (dialog && !dialog.contains(document.activeElement)) dialog.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
      else if ((this.enhancePanel || this.runeEnhance) && !this.main.contains(document.activeElement)) this.main.querySelector<HTMLElement>('.gear-enhance-screen button:not(:disabled)')?.focus({ preventScroll: true });
    }
    if (this.revealUi && !this.revealHost.hidden) this.drawReveal();
  }
  private home(state: ManagementSnapshot): [string, string] {
    const progress = state.progress.kind === 'HALL' ? state.progress.campaign : state.progress, stage = progress.kind === 'BOSS_READY' ? progress.bossStage : progress.stage;
    const label = progress.kind === 'BOSS_READY' ? 'Boss ready' : progress.kind === 'BOSS_FIGHT' ? 'Boss fight' : progress.kind === 'FARMING' ? `Farming ${CONFIG.stages[progress.stage - 1]?.id ?? ''}` : progress.kind === 'COMPLETE' ? 'Campaign complete' : `Pushing ${CONFIG.stages[stage - 1]?.id ?? ''}`;
    const party = state.partyIds.map((id, i) => {
      const hero = state.roster.find(h => h.id === id), hp = state.heroStats[id]?.maxHp ?? 0;
      const scale = this.root.dataset.preset === '960' ? 1 : this.portraitScale(id, 96, 125);
      return `<button class="px-home-hero" data-open-hero="${esc(id)}" ${control(`home-hero-${id}`)} aria-label="Open ${esc(shortName(id))}">
        <span>${['FRONT','MIDDLE','REAR'][i]}</span><span class="camp-portrait">${this.portrait(id, scale)}</span>
        <b>${esc(shortName(id))}</b><small>${esc(heroRankLabel(hero?.level ?? 1, hero?.evolve ?? 0))} · HP ${fmt(hp)}</small>${roleBadge(getPartyHeroDefinition(id).role)}</button>`;
    }).join('');
    const reserves = state.roster.filter(hero => !state.partyIds.includes(hero.id));
    const bench = reserves.slice(0, 5).map(hero => this.portrait(hero.id)).join('');
    const campaignAction = state.progress.kind !== 'HALL' && progress.kind === 'BOSS_READY' ? button('home-fight-boss', 'Fight boss', 'data-action="retry"', { primary: true, className: 'px-large-action' }) : '';
    const chapter = Math.ceil(stage / 10), info = CONFIG.stages[stage - 1];
    const steps = Array.from({ length: 10 }, (_, i) => `<i class="${i === 9 ? 'boss-step ' : ''}${i < (stage - 1) % 10 ? 'cleared' : i === (stage - 1) % 10 ? 'current' : ''}"></i>`).join('');
    return [`<h2>Dungeon camp</h2><div class="px-home-layout">
      <section class="px-home-campaign"><div class="campaign-scene">
        <h3>Chapter ${chapter} · Campaign</h3><strong>Stage ${esc(info?.id ?? '1-1')}</strong>
        <p>${state.progress.kind === 'HALL' ? esc(campaignPresentation(state.progress, false).management) : esc(label)} · ${info?.isBoss ? 'Boss encounter' : `${info?.waves.length ?? 3} waves`}</p>
      </div><div class="campaign-route" aria-label="Chapter ${chapter}, boss at stage 10">${steps}<span>Boss ${chapter}-10</span></div>
      <div class="px-home-actions">${button('home-stages', 'Open Stages', 'data-tab="stages"', { primary: !campaignAction, className: 'px-large-action' })}${button('home-formation', 'Edit formation', 'data-tab="formation"')}${campaignAction}</div></section>
      <section class="px-home-offline"><h3>Offline progress</h3><p class="camp-sub">Farm ${esc(state.offline.stageId)} · ${state.offline.capHours} hour cap</p>
        <dl class="camp-yields"><div><dt>Gold / hour</dt><dd>${fmt(state.offline.goldPerHour)}</dd></div><div><dt>XP / hero / hour</dt><dd>${fmt(state.offline.xpPerHour)}</dd></div></dl>
        <p class="camp-note">Estimated earnings. Chest progress carries over.</p></section>
      <section class="px-home-formation"><h3>Formation</h3><div class="px-home-party">${party}</div></section>
      <section class="px-home-roster"><h3>Roster</h3><div class="roster-count"><b>${state.roster.length}</b> / ${CONFIG.heroes.length} heroes owned</div>
        <div class="roster-meter" aria-hidden="true">${CONFIG.heroes.map((_, i) => `<i class="${i < state.roster.length ? 'owned' : ''}"></i>`).join('')}</div>
        <p class="camp-sub"><i class="ticket-icon"></i> ${state.tickets} Normal · ${state.eliteTickets} Elite</p>
        <div class="camp-reserves" aria-label="${reserves.length} reserve heroes">${bench}</div>
        <div class="roster-actions">${button('home-recruit', 'Recruit', 'data-tab="recruit"')}${button('home-heroes', 'Heroes', 'data-tab="heroes"')}</div></section>
      </div>`, ''];
  }
  private lockedHero(state: ManagementSnapshot): [string, string] {
    const definition = CONFIG.heroes.find(hero => hero.id === this.lockedHeroId);
    if (!definition || state.roster.some(hero => hero.id === definition.id)) { this.lockedHeroId = ''; return this.party(state); }
    const inRarity = CONFIG.heroes.filter(hero => hero.rarity === definition.rarity).length;
    const pool = definition.rarity === 'legendary' ? 'elite' : this.ticket;
    const odds = (ticketRates[pool][definition.rarity] * 100 / Math.max(1, inRarity)).toFixed(2);
    const backdrop = this.party(state)[0];
    return [`<div class="px-locked-backdrop" inert aria-hidden="true">${backdrop}</div><div class="px-howto-overlay"><section class="px-howto-card" role="dialog" aria-modal="true" data-rarity="${definition.rarity}" aria-label="How to recruit ${esc(shortName(definition.id))}"><div class="px-howto-portrait" ${heroFrameStyle(definition.rarity)}>${this.portrait(definition.id, this.portraitScale(definition.id, 96, 112))}</div><h3>${esc(shortName(definition.id))}</h3><p class="px-muted">${roleBadge(getPartyHeroDefinition(definition.id).role)} · ${definition.rarity}</p><p>${esc(activeSkillName(definition.id))} · Signature</p><div class="px-howto-odds"><small>Base odds per ${title(pool)} pull</small><strong>${odds}%</strong><small>Pity raises this</small></div>${button('howto-recruit', 'Go to Recruit', `data-go-recruit="${pool}"`, { primary: true, className: 'px-large-action' })}</section></div>`, ''];
  }
  private stages(state: ManagementSnapshot): [string, string] {
    if (this.stagePage !== 'campaign') return this.halls(state, this.stagePage);
    const progress = state.progress.kind === 'HALL' ? state.progress.campaign : state.progress;
    const current = progress.kind === 'BOSS_READY' ? progress.bossStage : progress.stage, chapter = this.stageChapter || (this.stageChapter = Math.ceil(current / 10));
    const nodes = Array.from({length: 10}, (_, i) => { const n = (chapter - 1) * 10 + i + 1, cleared = n <= state.highestCleared, active = n === current, selected = (this.stageSelection || current) === n; return `<button class="px-stage-node${cleared ? ' is-cleared' : ''}${active || selected ? ' is-current' : ''}${i === 9 ? ' is-boss' : ''}" data-stage-node="${n}" ${control(`stage-${n}`)} aria-pressed="${selected}"><b>${chapter}-${i + 1}</b><span>${i === 9 ? 'BOSS' : '3 waves'}</span><small>${cleared ? 'Cleared' : active ? 'Current' : 'Locked'}</small></button>`; }).join('');
    const campaign = campaignPresentation(state.progress, state.paused);
    const selected = this.stageSelection || current, selectedInfo = CONFIG.stages[selected - 1];
    const clock = selectedInfo?.isBoss ? `Boss · ${selectedInfo.timeoutSec}s timer` : `${selectedInfo?.waves.length ?? 3} waves · no stage timer`;
    return [`<h2>Stages</h2><div class="px-chapter-rail" aria-label="Choose chapter"><button class="px-chapter${chapter === 1 ? ' active' : ''}" ${control('chapter-1')} data-chapter="1" aria-pressed="${chapter === 1}">Ch 1</button><button class="px-chapter${chapter === 2 ? ' active' : ''}" ${control('chapter-2')} data-chapter="2" aria-pressed="${chapter === 2}">Ch 2</button>${button('halls-overview', 'Reliquary Halls', 'data-hall-page="overview"', { icon: 'sword' })}</div><div class="px-stage-grid">${nodes}</div><section class="px-stage-detail"><b>Stage ${esc(selectedInfo?.id ?? '1-1')}</b><p>Chapter ${chapter} · ${clock}</p><p>First clear: ${selectedInfo?.firstClearTickets ?? 0} ticket${selectedInfo?.firstClearTickets === 1 ? '' : 's'}. Full heal between stages; HP carries between waves.</p><div>${state.progress.kind === 'HALL' ? this.unpinButton(state) : ''}${campaign.action ? button('stage-push', campaign.action, 'data-action="retry"', { primary: true }) : ''}<span>Farm destination: ${esc(state.offline.stageId)}</span></div><small>${esc(campaign.management)}. Non-boss farm is time-scaled. Boss is not auto-retried.</small></section>`, ''];
  }
  private unpinButton(state: ManagementSnapshot): string {
    return button('hall-unpin', state.highestCleared === CONFIG.stages.length ? 'Unpin · Farm 2-10' : 'Unpin · Resume campaign', 'data-action="unpin-hall"');
  }

  private materialInventory(state: ManagementSnapshot): string {
    return `<section class="hall-inventory" aria-label="Material inventory"><b>Rations</b>
      ${rationSizes.map(size => `<span>${title(size)} <strong>${fmt(state.materials.rations[size])}</strong></span>`).join('')}
      <b>Skill Tomes</b><strong>${fmt(state.materials.tomes)}</strong></section>`;
  }

  private halls(state: ManagementSnapshot, page: 'overview' | HallId): [string, string] {
    const pin = state.progress.kind === 'HALL' ? state.progress : null;
    const inventory = this.materialInventory(state);
    const bar = `<div class="hall-bar">${button('hall-back', page === 'overview' ? 'Campaign stages' : 'All halls', page === 'overview' ? 'data-hall-page="campaign"' : 'data-hall-page="overview"')}
      <span>${pin ? `Pinned · ${hallLabel(pin.hall, pin.floor)}${pin.activeFloor !== pin.floor ? ' · Retry ready' : ''}` : 'Campaign active'}</span>${pin ? this.unpinButton(state) : ''}</div>`;
    if (page === 'overview') {
      const cards = hallIds.map(hall => {
        const def = CONFIG.halls[hall], available = unlockedFloors(state, hall), hero = hall === 'embers' ? 'fw' : 'ew2';
        const status = available ? `${state.halls.best[hall].length} / ${CONFIG.halls.gold.length} floors cleared` : `Locked · Clear ${CONFIG.stages[def.unlockStage - 1]!.id}`;
        return `<article class="hall-card hall-panel" data-hall="${hall}">
          <div class="hall-scene"><div>${this.portrait(hero, this.portraitScale(hero, 136, 136))}</div></div>
          <section><small>${def.echo} Echo</small><h3>${def.name}</h3>
          <p>${hall === 'embers' ? 'Rations' : 'Skill Tomes'} · ${status}</p>
          ${button('hall-' + hall, 'View floors', `data-hall-page="${hall}"`, { primary: !!available })}</section></article>`;
      }).join('');
      return [`<h2>Reliquary Halls</h2>${bar}<div class="hall-cards">${cards}</div>${inventory}`, ''];
    }
    const def = CONFIG.halls[page], floor = this.hallFloor, unlocked = unlockedFloors(state, page);
    const odds = hallDrops(page, floor), best = state.halls.best[page], pinned = pin?.hall === page && pin.floor === floor;
    const oddsText = (chance: number) => `${Number((chance * 100).toFixed(2))}%`;
    const materials = page === 'embers' ? odds.rations.flatMap((chance, i) => chance ? [`${title(rationSizes[i]!)} · ${oddsText(chance)}`] : []).join(' / ') : `Skill Tome · ${oddsText(odds.tomes)}`;
    const nodes = CONFIG.halls.gold.map((_, i) => {
      const n = i + 1, isPin = pin?.hall === page && pin.floor === n;
      const status = isPin ? 'Pinned' : best[i] ? 'Cleared' : n <= unlocked ? 'Open' : 'Locked';
      return `<button class="px-stage-node${best[i] ? ' is-cleared' : ''}${n === floor ? ' is-current' : ''}" data-hall-floor="${n}" ${control('hall-floor-' + n)} aria-pressed="${n === floor}">
        <b>Floor ${n}</b><small>${status}${isPin && best[i] ? ' · Cleared' : ''}</small></button>`;
    }).join('');
    const hint = !unlocked ? `Clear campaign ${CONFIG.stages[def.unlockStage - 1]!.id} to enter.` : floor > unlocked ? `Clear floor ${floor - 1} to enter.` : '';
    const action = pinned && pin.activeFloor !== floor ? button('hall-retry', 'Retry boss', 'data-action="retry"', { primary: true })
      : button('hall-pin', pinned ? 'Pinned' : 'Pin floor ' + floor, 'data-action="pin-hall"', { disabled: pinned || !!hint, primary: !hint && !pinned });
    return [`<h2>${def.name}</h2>${bar}<div class="px-stage-grid hall-grid">${nodes}</div>
      <section class="hall-detail hall-panel" data-hall="${page}"><div><small>${def.echo} Echo</small><h3>Floor ${floor}</h3>
      <p>Best clear · ${best[floor - 1] ? best[floor - 1]!.toFixed(2) + ' s' : 'Uncleared'}</p>
      <p>Cleave every ${def.cleaveEvery} attacks · Enrage at ${oddsText(def.enrageHpPct)} HP</p></div>
      <div><small>Per clear</small><p>${icon('gold')} ${fmt(CONFIG.halls.gold[floor - 1]!)} gold · ${oddsText(CONFIG.rewards.farmTicketChance)} ticket chance</p>
      <p>${page === 'embers' ? 'Rations · ' : ''}${materials}</p>
      <div class="hall-actions">${action}${hint ? `<span>${hint}</span>` : ''}</div></div></section>${inventory}`, ''];
  }

  private async loadComparison(snapshot: ManagementSnapshot, hero: LoadoutHero, gear: GearItem, detail: HTMLElement): Promise<void> {
    const generation = this.generation;
    const key = JSON.stringify([snapshot.revision, hero.id, gear, snapshot.partyIds, snapshot.heroStats, snapshot.roster.map(value => [value.id, value.equipment])]);
    if (this.comparisonRequest?.key === key) return;
    const request = { key };
    this.comparisonRequest = request;
    this.comparison = null;
    try {
      const result = await this.client.compare(hero.id, gear.id);
      if (this.isLive(generation) && this.comparisonRequest === request && detail.isConnected) {
        this.comparison = result; this.contentKey = ''; this.renderContent();
      }
    } catch {
      if (this.comparisonRequest === request) this.comparisonRequest = null;
    }
  }
  private ownerOf(state: ManagementSnapshot, id: string) { return state.roster.find(hero => Object.values(hero.equipment).includes(id as GameState['inventory'][number]['id'])); }
  private openEquip(heroId: string, slot: EquipSlot, opener: typeof this.equipOpener, itemId?: string): void {
    const hero = this.snapshotValue?.roster.find(value => value.id === heroId);
    if (!hero) return;
    this.selectedHero = heroId; this.equipSlot = slot; this.equipOpener = opener;
    this.equipOpen = true; this.enhancePanel = false; this.enhancePicker = false; this.enhanceResult = undefined; this.equipFilter = 'all'; this.openDropdown = null;
    this.comparisonRequest = null;
    this.selectEquipItem(itemId ?? hero.equipment[slot] ?? '');
  }
  private selectEquipItem(itemId: string): void {
    this.equipItem = itemId; this.upgradeReview = null; this.salvageReview = '';
    this.contentKey = ''; this.renderContent();
  }
  private leaveEquip(): void {
    this.equipOpen = false; this.enhancePanel = false; this.enhancePicker = false; this.enhanceResult = undefined;
    this.tab = this.equipOpener === 'gear' ? 'heroes' : this.equipOpener; this.restoreFocusControl = this.equipReturnFocusControl;
    this.openDropdown = null; this.contentKey = ''; this.renderNav(); this.renderContent();
  }
  private cycleEquipHero(direction: number): void {
    const roster = this.snapshotValue?.roster ?? []; if (!roster.length) return;
    const next = (roster.findIndex(hero => hero.id === this.selectedHero) + direction + roster.length) % roster.length;
    this.openEquip(roster[next]!.id, this.equipSlot, this.equipOpener, this.equipItem);
  }
  private gearSlot(state: ManagementSnapshot, hero: LoadoutHero, slot: EquipSlot, detail = false): string {
    const item = state.inventory.find(value => value.id === hero.equipment[slot]);
    const selected = this.equipOpen && this.equipSlot === slot;
    return `<button type="button" class="loadout-slot${item ? '' : ' is-empty'}" data-rarity="${item?.rarity ?? 'common'}"
      ${control(`${detail ? 'detail' : 'equip'}-slot-${slot}`)} data-${detail ? 'loadout' : 'equip'}-slot="${slot}" ${this.equipOpen ? `aria-pressed="${selected}"` : ''}>
      ${item ? icon(SLOT_ICON[slot]!) : '<strong class="gear-slot-plus" aria-hidden="true">+</strong>'}<span><b>${title(slot)}</b><small>${item ? rarityText(item.rarity, title(item.rarity) + (item.level ? ` +${item.level}` : '')) : 'Empty'}</small></span>
      ${detail && item ? `<small>${this.itemStatLine(item)}</small>` : ''}</button>`;
  }

  private updateDrawerMarkup(node: HTMLElement, html: string): void {
    if (this.drawerMarkup.get(node) === html) return;
    this.drawerMarkup.set(node, html);
    node.innerHTML = html;
  }

  private renderEquipDrawer(state: ManagementSnapshot, hero: LoadoutHero): void {
    // Keep the animated dialog and scrolling grid mounted while their contents update.
    const existing = this.main.querySelector('.gear-drawer');
    if (!existing || existing.classList.contains('rune-drawer')) {
      this.comparisonRequest = null;
      this.main.innerHTML = `<div class="hero-gear-underlay" inert></div><section class="gear-drawer gear-panel" role="dialog" aria-modal="true" aria-labelledby="gear-drawer-title" tabindex="-1">
        <header><h2 id="gear-drawer-title"></h2>${button('equip-back', 'Close', 'data-equip-back')}</header>
        <div class="gear-drawer-body"><div class="gear-drawer-grid"></div><section class="gear-drawer-detail"></section></div>
        <footer class="gear-drawer-filters" aria-label="Item filters"></footer></section>`;
    }
    const entries = drawerItems(state.inventory, state.roster, hero, this.equipSlot).filter(({ gear, wornBy }) =>
      this.equipFilter === 'all' || (this.equipFilter === 'free' ? !wornBy : gear.rarity === this.equipFilter));
    const current = state.inventory.find(item => item.id === hero.equipment[this.equipSlot]);
    const choice = entries.find(({ gear }) => gear.id === this.equipItem)
      ?? entries.find(({ gear }) => gear.id === current?.id) ?? entries[0];
    if (this.equipItem !== (choice?.gear.id ?? '')) {
      this.equipItem = choice?.gear.id ?? ''; this.comparisonRequest = null; this.salvageReview = '';
    }
    const pipCount = { common: 1, rare: 2, epic: 3, legendary: 4 };
    const cards = entries.map(({ gear, wornBy }) => `<button type="button" class="gear-drawer-card" data-rarity="${gear.rarity}" data-equip-item="${gear.id}" ${control(`equip-item-${gear.id}`)} aria-label="${esc(`${itemTitle(gear)} +${gear.level}${wornBy ? ` worn by ${shortName(wornBy.id)}` : ''}`)}">
      <span class="gear-card-art">${icon(SLOT_ICON[gear.slot]!)}</span><b>+${gear.level}</b><span class="gear-pips" aria-label="${pipCount[gear.rarity]} rarity pips">${'◆'.repeat(pipCount[gear.rarity])}</span>
      ${gear.locked ? '<i class="px-lock" aria-label="Locked"></i>' : ''}${wornBy ? `<span class="gear-card-avatar" title="Worn by ${esc(shortName(wornBy.id))}">${this.heroAvatar(wornBy.id, 19)}</span>` : ''}
      ${gear.acquiredAt.source === 'drop' && state.tick - gear.acquiredAt.tick < 1200 ? '<small class="gear-new">NEW</small>' : ''}</button>`).join('');
    const filters = ['all','free',...CONFIG.rarity.order].map(value => button(`equip-filter-${value}`, value === 'all' ? 'All' : value === 'free' ? 'Free' : title(value), `data-equip-filter="${value}"`, { selected: this.equipFilter === value })).join('');
    this.updateDrawerMarkup(this.main.querySelector<HTMLElement>('.hero-gear-underlay')!, this.heroLoadout(state, hero)[0]);
    this.updateDrawerMarkup(this.main.querySelector<HTMLElement>('#gear-drawer-title')!, `${title(this.equipSlot)} items <small>${entries.length} · Bag ${state.inventory.length}/${CONFIG.gear.inventoryCap}</small>`);
    const grid = this.main.querySelector<HTMLElement>('.gear-drawer-grid')!;
    const scrollKey = `equip-list-${hero.id}-${this.equipSlot}-${this.equipFilter}`;
    if (grid.dataset.scroll !== scrollKey) {
      grid.dataset.scroll = scrollKey;
      grid.scrollTop = 0;
    }
    this.updateDrawerMarkup(grid, cards || '<p class="gear-empty">No matching items.</p>');
    for (const card of grid.querySelectorAll<HTMLElement>('[data-equip-item]')) {
      const pressed = String(card.dataset.equipItem === this.equipItem);
      if (card.getAttribute('aria-pressed') !== pressed) card.setAttribute('aria-pressed', pressed);
    }
    const detail = this.main.querySelector<HTMLElement>('.gear-drawer-detail')!;
    if (choice) void this.loadComparison(state, hero, choice.gear, detail);
    this.updateDrawerMarkup(detail, choice ? this.compareItem(state, hero, choice.gear, choice.wornBy, current) : '<p>Choose an item.</p>');
    this.updateDrawerMarkup(this.main.querySelector<HTMLElement>('.gear-drawer-filters')!, filters);
  }

  private enhanceScreen(state: ManagementSnapshot, hero: LoadoutHero): [string, string] {
    const item = state.inventory.find(value => value.id === this.equipItem)!;
    const maxed = item.level >= CONFIG.gear.upgrade.maxLevel, next = Math.min(CONFIG.gear.upgrade.maxLevel, item.level + 1);
    const rate = maxed ? 0 : enhanceRate(next), cost = upgradeCost(item);
    const currentLines = this.itemStatLine(item).split(' · '), nextLines = this.itemStatLine({ ...item, level: next }).split(' · ');
    const main = `${currentLines[0] ?? ''} → ${nextLines[0] ?? ''}`;
    const other = currentLines.slice(1).map((line, index) => `<p>${line} → ${nextLines[index + 1] ?? line}</p>`).join('');
    const targets = ENHANCE_TARGETS.map(target => button(`enhance-target-${target}`, `+${target}`, `data-action="enhance-target" data-value="${target}"`, { selected: this.enhanceTarget === target, disabled: target <= item.level })).join('');
    const picker = this.enhancePicker ? `<div class="gear-modal-shade"><section class="gear-panel gear-enhance-modal" role="dialog" aria-modal="true" aria-label="Select desired enhancement level" tabindex="-1"><h3>SELECT DESIRED ENHANCEMENT LEVEL</h3><div class="gear-targets">${targets}</div><p>Estimated cost including failures: <b>${fmt(expectedEnhanceCost(item, this.enhanceTarget))} G</b></p><p>Gold available: ${fmt(state.gold)} G</p><footer>${button('enhance-cancel', 'Cancel', 'data-action="enhance-cancel"')}${button('enhance-auto', 'Auto Enhance', 'data-action="enhance-auto"', { primary: true, disabled: this.enhanceTarget <= item.level })}</footer></section></div>` : '';
    const result = this.enhanceResult;
    const summary = result ? `<div class="gear-modal-shade"><section class="gear-panel gear-enhance-modal" role="dialog" aria-modal="true" aria-label="Enhancement result" tabindex="-1"><h3>ENHANCEMENT RESULT</h3><p>+${result.from} → +${result.to}</p><p>${plural(result.attempts, 'attempt')} · ${plural(result.successes, 'success', 'successes')} · ${plural(result.failures, 'failure')}</p><p>${fmt(result.goldSpent)} gold spent</p><p>${result.stop === 'target' ? 'Reached target' : result.stop === 'gold' ? 'Stopped: out of gold' : result.stop === 'max' ? 'Stopped: maximum level' : 'Stopped: safety limit'}</p>${button('enhance-result-close', 'Close', 'data-action="enhance-result-close"', { primary: true })}</section></div>` : '';
    const book = this.heroLoadout(state, hero)[0];
    return [`<div class="hero-gear-underlay" inert>${book}</div><section class="gear-enhance-screen gear-panel" aria-label="Equipment enhancement" tabindex="-1">
      <header>${button('enhance-back', '‹ Items', 'data-action="enhance-back"')}<h2>Equipment Enhancement</h2><span>Gold ${fmt(state.gold)}</span></header>
      <div class="gear-enhance-art" data-rarity="${item.rarity}">${icon(SLOT_ICON[item.slot]!)}<b>+${item.level}</b></div><h3>${esc(itemTitle(item))}</h3>
      <strong class="gear-enhance-level">${maxed ? 'MAX' : `+${item.level} → +${next}`}</strong><p class="gear-enhance-rate" data-rate="${rate >= 0.75 ? 'high' : rate >= 0.6 ? 'mid' : 'low'}">${maxed ? 'Maximum level' : `Success Rate: ${Math.round(rate * 100)}%`}</p>
      <p>Gear can be enhanced up to +${CONFIG.gear.upgrade.maxLevel}. Failed attempts spend gold and keep the level.</p>
      <div class="gear-enhance-stats gear-panel"><h3>Main stat</h3><strong>${main}</strong>${other ? `<h4>Other stats</h4>${other}` : ''}</div>
      <p class="gear-enhance-feedback" role="status">${esc(this.enhanceFeedback)}</p><footer>${button('enhance-picker', 'Auto Enhance', 'data-action="enhance-picker"', { disabled: maxed })}${button('enhance-one', maxed ? 'MAX' : `Enhance · ${fmt(cost)} G`, 'data-action="enhance-one"', { primary: true, disabled: maxed || state.gold < cost })}</footer>
      </section>${picker}${summary}`, ''];
  }

  private compareItem(state: ManagementSnapshot, hero: LoadoutHero, item: GearItem, owner: LoadoutHero | undefined, current: GearItem | undefined): string {
    const worn = current?.id === item.id;
    const result = this.comparison;
    const rows = result ? ([['Power', powerParts(hero, result.before).total, powerParts(hero, result.after).total], ['HP', result.before.maxHp, result.after.maxHp], ['ATK', result.before.atk, result.after.atk],
      ['DEF', result.before.def, result.after.def], ['SPD', result.before.spd, result.after.spd]] as const).filter(([label, before, after], index) => index === 0 || after !== before || itemTouches(item, label)).map(([label, before, after]) => {
      const delta = after - before;
      return `<tr><th scope="row">${label}</th><td>${fmt(before)}</td><td>${fmt(after)}</td><td class="${delta > 0 ? 'px-green' : delta < 0 ? 'px-red' : 'px-muted'}">${delta ? (delta > 0 ? '+' : '') + fmt(delta) : '—'}</td></tr>`;
    }).join('') : '';
    const review = this.salvageReview === item.id && !owner && !item.locked;
    const source = owner && !worn ? `Move from ${esc(shortName(owner.id))}` : worn ? 'Equipped' : 'In stash';
    const payout = fmt(salvageGold(item));
    const pips = { common: 1, rare: 2, epic: 3, legendary: 4 }[item.rarity];
    const powerDelta = result ? powerParts(hero, result.after).total - powerParts(hero, result.before).total : 0;
    return `<div class="gear-detail-scroll" data-scroll="equip-detail-${hero.id}-${item.id}"><div class="gear-preview"><span class="gear-glyph" data-rarity="${item.rarity}">${icon(SLOT_ICON[item.slot]!)}</span>
      <div><b>${rarityText(item.rarity, itemTitle(item))} +${item.level}/${CONFIG.gear.upgrade.maxLevel}</b><small>${'◆'.repeat(pips)} · ${source}${item.locked ? ' · Locked' : ''}</small></div></div>
      <strong class="gear-main-stat">${this.itemStatLine(item).split(' · ')[0]}</strong><p class="px-muted">${this.itemStatLine(item).split(' · ').slice(1).join(' · ')}</p>
      <p class="gear-power-delta">${result ? `Power ${powerDelta >= 0 ? '+' : ''}${fmt(powerDelta)} vs this hero’s current ${title(item.slot)}` : 'Calculating Power…'}</p>
      <p class="gear-compare-caption">On ${esc(shortName(hero.id))} · ${current ? esc(itemTitle(current)) + ' +' + current.level : 'Empty slot'}</p>
      <table class="gear-deltas px-equip-deltas"><thead><tr><th>Stat</th><th>Now</th><th>With item</th><th>Change</th></tr></thead><tbody>${rows}</tbody></table>
      ${result ? `<p class="gear-utility">Basic DPS ${result.delta.basicDps >= 0 ? '+' : ''}${result.delta.basicDps.toFixed(2)} · Party utility ${result.partyUtilityGain >= 0 ? '+' : ''}${result.partyUtilityGain.toFixed(2)}</p>` : ''}</div>
      <div class="gear-actions">${review ? `<p>Salvage ${esc(itemTitle(item))} +${item.level} for ${payout} gold?</p>
        ${button('salvage-cancel', 'Cancel', 'data-action="cancel-salvage"')}${button('salvage-confirm', 'Confirm salvage', 'data-action="confirm-salvage"')}` : `
        ${button('equip-apply', worn ? 'Unequip' : owner ? 'Transfer & equip' : 'Equip', `data-action="${worn ? 'unequip' : 'equip-selected'}"`, { primary: true, className: 'gear-apply' })}
        ${button('equip-upgrade', item.level >= CONFIG.gear.upgrade.maxLevel ? 'Max level' : 'Enhance', 'data-action="equip-upgrade"', { disabled: item.level >= CONFIG.gear.upgrade.maxLevel })}
        ${button('equip-lock', item.locked ? 'Unlock' : 'Lock', `data-equip-lock="${!!item.locked}"`, { disabled: !item.locked && state.inventory.filter(value => value.locked).length >= state.lockMax })}
        ${button('equip-salvage', `Salvage · ${payout} G`, 'data-action="salvage"', { disabled: !!owner || !!item.locked })}
      `}</div>`;
  }
  private itemStatLine(item: ManagementSnapshot['inventory'][number]): string { const mult=1+CONFIG.gear.upgrade.mainPerLevel*item.level; const values=[item.stats.hp?`HP +${fmt(item.stats.hp*mult)}`:'',item.stats.atk?`ATK +${fmt(item.stats.atk*mult)}`:'',item.stats.def?`DEF +${fmt(item.stats.def*mult)}`:'',item.stats.hpPct?`HP +${fmt(item.stats.hpPct*mult*100)}%`:'',item.stats.atkPct?`ATK +${fmt(item.stats.atkPct*mult*100)}%`:'',item.stats.speedPct?`SPD +${fmt(item.stats.speedPct*mult*100)}%`:'',item.stats.critChance?`CRIT +${fmt(item.stats.critChance*mult*100)}%`:'',item.stats.critDamage?`CRIT DMG +${fmt(item.stats.critDamage*mult*100)}%`:''].filter(Boolean); return values.join(' · '); }
  /** Party (§7.1): preset row, coverage, three 96×88 formation slots, 88×80 roster cards (scroll), inspector with Assign/Lock pinned. */
  private party(state: ManagementSnapshot): [string, string] {
    if (this.partyWorkspace === 'heroes') return this.heroLoadout(state);
    const selected = state.roster.find(hero => hero.id === this.selectedHero) ?? state.roster.find(hero => hero.id === state.partyIds[0]);
    if (!this.selectedHero && selected) this.selectedHero = selected.id;
    const definitions = state.partyIds.map(id => getPartyHeroDefinition(id));
    const preset = state.partyPreset ?? 'balanced';
    const missing = preset === 'fastFarm' ? [!definitions.some(value => value.tags.includes('aoe') && value.role === 'dps') && 'AoE damage', !definitions.some(value => value.role === 'dps' && !value.tags.includes('aoe')) && 'single target damage', !definitions.some(value => value.role === 'tank') && 'tank']
      : preset === 'bossSustain' ? [!definitions.some(value => value.role === 'tank') && 'tank', !definitions.some(value => value.role === 'dps' && !value.tags.includes('aoe')) && 'single target damage', !definitions.some(value => value.tags.includes('healer')) && 'healer']
      : [!definitions.some(value => value.role === 'tank') && 'tank', !definitions.some(value => value.role === 'dps') && 'damage', !definitions.some(value => value.role === 'support') && 'support'];
    const coverage = missing.filter((value): value is string => !!value);
    const owned = state.roster.map(hero => { const role = getPartyHeroDefinition(hero.id).role; return `<button type="button" class="px-card px-dnd-source${hero.id === selected?.id ? ' px-sel' : ''}" ${control(`hero-${hero.id}`)} data-hero="${esc(hero.id)}" data-drag-hero="${esc(hero.id)}" aria-label="${esc(`${heroName(hero.id)}, ${role}, level ${hero.level}${state.partyIds.includes(hero.id) ? `, deployed ${['Front', 'Middle', 'Rear'][state.partyIds.indexOf(hero.id)]}` : ', on bench'}. Select or drag to a slot.`)}" aria-pressed="${hero.id === selected?.id}" data-help="${esc(`${heroName(hero.id)} · ${role} · level ${hero.level} · ${state.partyIds.includes(hero.id) ? `deployed ${['Front', 'Middle', 'Rear'][state.partyIds.indexOf(hero.id)]}` : 'bench'} · drag to a slot or select and Assign.`)}">${this.portrait(hero.id)}<span class="px-name">${esc(shortName(hero.id))}</span>${roleBadge(role)}<span class="px-card-lv">${esc(heroRankLabel(hero.level, hero.evolve))}</span><span class="px-drag-grip" data-drag-grip="${esc(hero.id)}" aria-hidden="true"></span></button>`; }).join('');
    const formationSlots = state.partyIds.map((id, index) => { const hero = state.roster.find(value => value.id === id), role = getPartyHeroDefinition(id).role; return `<article class="px-formation px-wide-formation px-dnd-target${this.selectedPartySlot === index ? ' px-sel' : ''}" data-drag-hero="${esc(id)}"><button type="button" class="px-slot-select" ${heroFrameStyle(heroConfig(id).rarity)} ${control(`party-slot-${index}`)} data-party-slot="${index}" aria-label="Select ${['Front', 'Middle', 'Rear'][index]} slot" aria-pressed="${this.selectedPartySlot === index}" data-help="${esc(`${['Front', 'Middle', 'Rear'][index]} · changes apply at the next encounter.`)}"><span class="px-index">${['FRONT', 'MIDDLE', 'REAR'][index]}</span>${this.portrait(id, this.portraitScale(id, this.root.dataset.preset === '960' ? 96 : 112, this.root.dataset.preset === '960' ? 96 : 112))}<span class="px-slot-name">${esc(shortName(id))} · ${title(heroConfig(id).rarity)}</span><span class="px-stars">${esc(heroRankLabel(hero?.level ?? 1, hero?.evolve ?? 0))}</span>${roleBadge(role)}</button><div class="px-slot-actions"><button type="button" class="px-v2-slot-equip" ${control(`formation-equip-${id}`)} data-equip-slot="weapon" aria-label="Equip gear for ${esc(shortName(id))}">Equip</button><button type="button" class="px-btn px-v2-slot-detail" data-open-hero="${esc(id)}" ${control(`formation-detail-${id}`)} aria-label="Open ${esc(shortName(id))} details">Details</button></div><span class="px-drag-grip" data-drag-grip="${esc(id)}" aria-hidden="true"></span>${hero?.partyLocked ? '<i class="px-lock" aria-label="Preset locked"></i>' : ''}</article>`; }).join('');
    const changed = state.partyIds.some((id, i) => state.deployedPartyIds?.[i] !== id);
    return [`<h2 >Formation</h2><section class="px-formation-view" aria-label="Party formation"><div class="px-formation-toolbar"><div class="px-formation-tools">${this.dropdown('party-preset', 'Preset', PRESETS, preset, 142, 'data-setting="party-preset"')}${button('auto-party', 'Apply preset', 'data-action="auto-party"', { primary: true })}${button('auto-equip', 'Auto-equip', 'data-action="auto-equip"')}</div><div class="px-formation-tools">${button('workspace-heroes', 'Heroes', 'data-party-workspace="heroes"', { selected: false })}${button('workspace-formation', 'Formation', 'data-party-workspace="formation"', { selected: true })}${button('formation-help', '?', 'data-help-toggle data-help="Front is nearest the enemy. Drag heroes between slots to swap or from the roster to replace. Manual assignments override preset locks and apply at the next encounter."', { aria: 'Formation help' })}</div></div><div class="px-formation-help-row"><span class="px-coverage ${coverage.length ? 'px-warn' : ''}" ${coverage.length ? `data-help="${esc(`Coverage missing: ${coverage.join(', ')}. Choose a different preset or assign heroes manually.`)}"` : 'data-help="Role coverage is complete for this preset."'}>${coverage.length ? `Missing: ${coverage.join(', ')}` : 'Coverage complete'}</span><span>${changed ? 'Formation applies at the next encounter.' : 'Drag a hero to a slot, or select and Assign.'}</span></div><div class="px-formations px-formations-large">${formationSlots}</div><div class="px-formation-roster" data-scroll="formation-roster" aria-label="Owned heroes">${owned}</div><div class="px-formation-assign">${button(`assign-${selected?.id ?? ''}`, `Assign to ${['Front', 'Middle', 'Rear'][this.selectedPartySlot]}`, `data-assign="${esc(selected?.id ?? '')}"`, { primary: true, disabled: !selected || this.formationPending, aria: `Assign ${selected ? heroName(selected.id) : 'selected hero'} to ${['Front', 'Middle', 'Rear'][this.selectedPartySlot]}` })}${selected ? button(`formation-lock-${selected.id}`, selected.partyLocked ? 'Unlock preset slot' : 'Lock preset slot', `data-lock-hero="${esc(selected.id)}" data-locked="${selected.partyLocked === true}"`, { selected: selected.partyLocked === true, disabled: this.formationPending }) : ''}<span class="px-muted">${selected ? esc(shortName(selected.id)) : 'Select a hero'}</span></div></section>`, '<span></span>'];
  }

  private handleSkillClick(control: string): void {
    const state = this.snapshotValue, hero = state?.roster.find(h => h.id === this.selectedHero);
    if (!state || !hero) return;
    switch (control) {
      case 'review': {
        const action: RankSkill = { type: 'rankSkill', heroId: hero.id, rank: (hero.skillRank ?? 0) + 1 };
        if (skillRankReason(state, action)) return;
        this.skillReview = { action, revision: state.revision };
        this.restoreFocusControl = 'skill-cancel';
        break;
      }
      case 'cancel':
        this.skillReview = null;
        this.restoreFocusControl = 'skill-review';
        break;
      case 'pay': {
        if (!this.skillReview) return;
        const { action, revision } = this.skillReview;
        this.skillReview = null;
        this.restoreFocusControl = 'open-skills';
        void this.command(action, revision);
        break;
      }
      default: return;
    }
    this.contentKey = '';
    this.renderContent();
  }

  private skillScreen(state: ManagementSnapshot, hero: LoadoutHero, confirm = false): string {
    const rank = hero.skillRank ?? 0, rules = CONFIG.skillTomes, cost = rules.ranks[rank];
    const name = esc(shortName(hero.id)), skill = esc(activeSkillName(hero.id));
    const next = rank + 1, action: RankSkill = { type: 'rankSkill', heroId: hero.id, rank: next };
    const reason = skillRankReason(state, this.skillReview?.action ?? action);
    const pips = rules.ranks.map((_, i) => `<i class="${i < rank ? 'filled' : ''}"></i>`).join('');
    const effects = (fromRank: number) => skillEffects(hero.id, fromRank).map(row =>
      `<div><dt>${row.label}</dt><dd>${row.before}${row.after ? ` <span>→</span> <b>${row.after}</b>` : ''}</dd></div>`).join('');
    const price = cost ? `${rules.tomesPerRank} Tome + ${fmt(cost.gold)} gold` : '';
    if (!confirm || !this.skillReview) return `<div class="hero-skills"><article><span class="hero-caption">Signature · Rank ${rank} / ${rules.ranks.length}</span>
      <h3>${skill}</h3><p>${esc(activeDescription(hero.id, rank))}.</p>
      <dl class="skill-effects">${effects(rank)}</dl></article>
      <article class="hero-training"><span class="hero-caption">Skill Tomes</span><h3>${cost ? 'Train rank ' + next : 'Fully trained'}</h3>
      <div class="skill-pips" aria-label="Rank ${rank}">${pips}</div>
      <p>${price}</p>${cost ? button('skill-review', 'Review training', 'data-skill-control="review"', { disabled: !!reason }) : ''}
      <small>${reason ? esc(reason) + ' ' : ''}${fmt(state.materials.tomes)} Tomes owned</small></article></div>
      ${this.abilityNotes(hero)}`;
    const reviewed = this.skillReview.action.rank, fee = rules.ranks[reviewed - 1]!.gold;
    return `<div class="star-overlay"><section class="gear-panel star-confirm" role="dialog" aria-modal="true" aria-label="Confirm skill rank">
      <small>${name} · ${skill}</small><h3>Train rank ${reviewed}?</h3>
      <dl class="skill-effects">${effects(reviewed - 1)}</dl>
      <div class="star-price">${rules.tomesPerRank} Tome + ${fmt(fee)} gold</div>
      <div>${button('skill-cancel', 'Cancel', 'data-skill-control="cancel"')}${button('skill-pay', 'Confirm spend', 'data-skill-control="pay"', { primary: true, disabled: !!reason })}</div>
      ${reason ? `<p class="star-reason">${esc(reason)}</p>` : ''}</section></div>`;
  }

  private progressionIcons() {
    return {
      basic: asset('ui/icon-ration-basic.png'), fine: asset('ui/icon-ration-fine.png'), rich: asset('ui/icon-ration-rich.png'),
      stone: asset('ui/icon-stone.png'), gold: asset('ui/icon-gold.png'),
      face: (heroId: string) => this.heroAvatar(heroId, 16),
    };
  }
  private progressionScreen(state: ManagementSnapshot, hero: LoadoutHero, tab: 'levelUp' | 'evolve'): string {
    const icons = this.progressionIcons();
    return tab === 'levelUp' ? renderLevelUp(state, hero, icons) : renderEvolve(state, hero, icons);
  }

  private abilityNotes(selected: LoadoutHero): string {
    const definition = getPartyHeroDefinition(selected.id);
    const basicNames: Record<string,string> = { 'guardian-strike':'Guardian Strike', 'bruiser-strike':'Brute Strike', 'melee-cleave-strike':'Cleave', 'ranger-shot':'Ranger Shot', 'priest-heal-or-bolt':'Prayer', 'hex-bolt':'Hex Bolt', 'banner-bolt':'Banner Bolt', 'arcane-bolt':'Arcane Bolt', 'wide-cleave-strike':'Wide Cleave', 'duelist-strike':'Duelist Strike', 'long-range-shot':'Long Shot' };
    const passiveNames: Record<string,string> = { intercept:'Intercept', fourthSelfHeal:'Fourth Strike Heal', sameTargetRamp:'Focused Assault', fourthBonus:'Fourth Shot', healGuard:'Heal Guard', firstWeakenShield:'Opening Ward', livingAura:'Living Banner', thirdSplash:'Third Shot Splash', fourthGuard:'Fourth Hit Guard' };
    const passive = definition.passive;
    const passiveDescription = passive.kind === 'healGuard' ? `When healing an ally, grants ${pct(passive.coefficient ?? 0)} damage reduction for ${passive.durationTurns} turns.`
      : passive.kind === 'sameTargetRamp' ? `Repeated attacks on one target gain ${pct(passive.coefficient ?? 0)} damage, up to ${pct(passive.cap ?? 0)}.`
      : passive.kind === 'intercept' ? `Retired in formation combat.`
      : passive.kind === 'fourthSelfHeal' ? `Every fourth strike heals ${pct(passive.coefficient ?? 0)} of dealt damage.`
      : passive.kind === 'fourthBonus' ? `Every fourth shot deals ${pct(passive.coefficient ?? 0)} bonus damage.`
      : passive.kind === 'firstWeakenShield' ? `The first weaken grants a ${pct(passive.shieldFraction ?? 0)} max HP shield for ${passive.durationTurns} turns.`
      : passive.kind === 'livingAura' ? `Reduces enemy attack by ${pct(passive.atkReduction ?? 0)} while alive.`
      : passive.kind === 'thirdSplash' ? `Every third shot splashes ${pct(passive.coefficient ?? 0)} damage in ${passive.radius ?? 0} range.`
      : passive.kind === 'fourthGuard' ? `Every fourth hit grants the party a defensive guard.` : definition.strength;
    const skills = [
      ['B', basicNames[definition.basic.id] ?? 'Basic Attack', 'Basic', `${definition.basic.id === 'priest-heal-or-bolt' ? 'Heal a wounded ally; when no ally needs healing, bolt an enemy' : `${definition.basic.style} attack`} · ${definition.basic.coefficient}× coefficient${definition.basic.id === 'priest-heal-or-bolt' ? ' (0.7× damage fallback)' : ''}.`],
      ['S', activeSkillName(selected.id), `Signature · Rank ${selected.skillRank ?? 0}`, `${activeDescription(selected.id, selected.skillRank)}. Casts on the first eligible turn.`],
      ['P', passiveNames[passive.kind] ?? 'Passive', 'Passive', passiveDescription],
    ].map(([mark, name, kind, description]) => `<article class="px-v2-skill"><i>${mark}</i><div><b>${esc(name!)}</b><small>${esc(kind!)}</small><p>${esc(description!)}</p></div></article>`).join('');
    return `<div class="ability-notes">${button('abilities', this.showAbilities ? 'Hide ability details' : 'Ability details', `data-action="abilities" aria-expanded="${this.showAbilities}"`)}${this.showAbilities ? skills + '<p>Tome sources · Hall of Hexes, the Shard Altar and releasing a hero.</p>' : ''}</div>`;
  }

  private enterHeroes(): void {
    this.selectedHero = '';
    this.detailsOpener = 'heroes';
    this.heroDetailTab = heroTabs[0];
    this.evolveReview = null;
    this.skillReview = null;
    this.showAbilities = false;
    this.heroRoleFilter = this.heroRarityFilter = 'all';
  }

  private powerChange(id: string): string {
    const delta = this.powerDelta?.id === id ? this.powerDelta.value : 0;
    return delta ? `<strong class="hero-power-change" role="status">${delta > 0 ? '+' : ''}${fmt(delta)} Power</strong>` : '';
  }

  private heroStatsTab(state: ManagementSnapshot, hero: LoadoutHero): string {
    const parts = powerParts(hero, state.heroStats[hero.id]!, runeUtility(state,hero)), split = heroGearStats(state, hero);
    const two = (n: number) => Number(n.toFixed(2)).toLocaleString();
    const plus = (value: string, gear: number) => gear ? `${value} <span class="stat-gear">${gear < 0 ? '- ' : '+ '}${two(Math.abs(gear))}</span>` : value;
    const plusPct = (value: number, gear: number) => gear ? `${pct(value)} <span class="stat-gear">${gear < 0 ? '- ' : '+ '}${pct(Math.abs(gear))}</span>` : pct(value);
    const rows: [string, string][] = [
      ['HP', plus(fmt(split.hero.hp), split.gear.hp)],
      ['ATK', plus(fmt(split.hero.atk), split.gear.atk)],
      ['DEF', plus(fmt(split.hero.def), split.gear.def)],
      ['SPD', plus(fmt(split.hero.spd), split.gear.spd)],
      ['Crit chance', plusPct(split.hero.critChance, split.gear.critChance)],
      ['Crit damage', plusPct(split.hero.critDamage, split.gear.critDamage)],
      ['Skill potency', pct(parts.potency * (1 + (runeBonuses(state,hero).skillPotency ?? 0)))],
    ];
    return `<div class="stat-heading"><h3>Stats</h3><span>Hero <span class="stat-gear">+ gear/runes</span></span></div>
      <dl class="hero-stats">${rows.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>
      <p class="stat-note">Hero stats include base, rarity, level and evolution. Tome ranks and Focus runes raise skill potency. <span class="stat-gear">+ N</span> is from equipped gear and runes.</p>`;
  }

  private rosterCard({ hero, rarity, power, name }: HeroEntry, party: string[]): string {
    const narrow = this.root.dataset.preset === '960';
    const slot = party.indexOf(hero.id);
    return `<button class="hero-card" type="button" ${heroFrameStyle(rarity)} ${control('hero-'+hero.id)} data-hero="${hero.id}" data-details-open aria-pressed="${hero.id === this.selectedHero}">
      <span class="card-scene"><small>${title(rarity)}</small>${this.portrait(hero.id, this.portraitScale(hero.id, 76, narrow ? 52 : 64))}
      ${slot >= 0 ? `<i title="Formation slot ${slot+1}" aria-label="Formation slot ${slot+1}">F${slot+1}</i>` : ''}</span>
      <span class="card-name">${roleBadge(getPartyHeroDefinition(hero.id).role)}${esc(name)}</span>
      <span class="card-meta">${esc(heroRankLabel(hero.level, hero.evolve))}</span>
      <span class="card-power">Power <b>${fmt(power)}</b></span></button>`;
  }

  private runeStat(stat: string, value: number): string {
    const names: Record<string,string> = { atk: 'ATK', hp: 'HP', def: 'DEF', spd: 'SPD', atkPct: 'ATK', hpPct: 'HP', defPct: 'DEF', critChance: 'Crit rate', critDamage: 'Crit dmg' };
    return `${names[stat] ?? stat} +${stat.endsWith('Pct') || stat.startsWith('crit') ? `${Math.round(value * 1000) / 10}%` : fmt(value)}`;
  }
  private runeBonusText(bonus: Record<string, number>): string {
    const names: Record<string,string> = { spdPct: 'SPD', atkPct: 'ATK', hpPct: 'HP', defPct: 'DEF', critChance: 'Crit rate', critDamage: 'Crit dmg', startShield: 'Start shield', healingReceived: 'Healing received', turnHeal: 'Heal each turn', skillPotency: 'Skill potency', lifesteal: 'Lifesteal', damageReduction: 'Damage taken -' };
    return Object.entries(bonus).map(([key,value]) => `${names[key] ?? key} ${key === 'damageReduction' ? '-' : '+'}${Math.round(value * 1000) / 10}%`).join(', ');
  }
  private runeTab(state: ManagementSnapshot, hero: LoadoutHero): string {
    if (state.highestCleared < CONFIG.runes.unlockStage) return '<section class="gear-panel rune-locked"><h3>Runes locked</h3><p>Unlocks after clearing 1-10.</p></section>';
    const worn = runeSlots(hero), counts = activeRuneSets(state, hero);
    const icons = worn.map((id, index) => {
      const slot = index + 1, rune = state.runes.find(value => value.id === id), shape = runeShape(slot);
      return `<button type="button" class="rune-ring-slot" data-rarity="${rune?.rarity ?? 'common'}" data-rune-slot="${slot}" ${control(`rune-slot-${slot}`)} aria-label="Slot ${slot}${rune ? ` ${rune.set} ${rune.rarity} +${rune.level}` : ' empty'}"><img src="${asset(rune ? runeIcon(rune) : `assets/runes/empty-${shape}.png`)}" alt=""><b>${slot}</b>${rune ? `<small>+${rune.level}</small>` : '<strong>+</strong>'}</button>`;
    }).join('');
    const loose = runeSetSchema.options.filter(set => counts[set] === 1).map(set => `${title(set)} ${counts[set]}`).join(' · ');
    const sets = runeSetSchema.options.filter(set => counts[set] >= 2).sort((a, b) => counts[b] - counts[a]).map(set => {
      const count = counts[set], config = CONFIG.runes.sets[set];
      return `<div class="rune-set-row" data-active="${count >= 2}"><img src="${asset(`assets/runes/${set}-pebble-rare.png`)}" alt=""><div><b>${title(set)} ${Math.min(count, 4)}/4${count >= 4 ? ' · 4pc' : count >= 2 ? ' · 2pc' : ''}</b><small class="${count >= 2 ? 'px-green' : 'px-muted'}">2pc ${this.runeBonusText(config.two)}</small><small class="${count >= 4 ? 'px-green' : 'px-muted'}">4pc ${this.runeBonusText(config.four)}</small></div></div>`;
    }).join('') || '<p class="px-muted">Equip 2 runes of one set to activate its bonus.</p>';
    const looseLine = loose ? `<p class="rune-loose px-muted">Also worn: ${loose}</p>` : '';
    const full = state.heroStats[hero.id]!, base = state.runes.length ? this.runeStatsWithout(state, hero) : full;
    const totals = [['ATK',full.atk-base.atk],['HP',full.maxHp-base.maxHp],['DEF',full.def-base.def],['SPD',full.spd-base.spd],['Crit rate',Math.round((full.critChance-base.critChance)*1000)/10],['Crit dmg',Math.round((full.critDamage-base.critDamage)*1000)/10]] as const;
    return `<div class="rune-layout"><div class="rune-left"><div class="rune-ring">${icons}</div><div class="hero-gear-actions rune-actions">${button('rune-best','Use best runes','data-action="rune-best"')}${button('rune-unequip-all','Unequip all','data-action="rune-unequip-all"',{ disabled: !worn.some(Boolean) })}</div><p class="rune-note px-green" role="status">${esc(this.runeNote)}</p><small class="px-muted">Rune bag ${state.runes.length}/${CONFIG.runes.inventoryCap}</small></div><section class="rune-summary"><h3>Active sets</h3><div class="rune-set-list">${sets}</div>${looseLine}<h3>Rune bonuses</h3><div class="rune-total-list">${totals.map(([name,value]) => `<span>${name} <b>+${name.startsWith('Crit') ? `${Math.round(value * 10) / 10}%` : fmt(value)}</b></span>`).join('')}</div></section></div>`;
  }
  private runeStatsWithout(state: ManagementSnapshot, hero: LoadoutHero) {
    const copy = { ...hero, runes: undefined };
    // The snapshot supplies the same inventory used for the displayed hero stat pipeline.
    return heroStats(state, copy);
  }
  private renderRuneDrawer(state: ManagementSnapshot, hero: LoadoutHero): void {
    // Keep the animated dialog and scrolling grid mounted while their contents update.
    if (!this.main.querySelector('.rune-drawer')) {
      this.main.innerHTML = `<div class="hero-gear-underlay" inert></div><section class="gear-drawer gear-panel rune-drawer" role="dialog" aria-modal="true" aria-labelledby="rune-drawer-title" tabindex="-1">
        <header><h2 id="rune-drawer-title"></h2>${button('rune-close','Close','data-action="rune-close"')}</header>
        <div class="gear-drawer-body"><div class="gear-drawer-grid"></div><section class="gear-drawer-detail"></section></div>
        <footer class="gear-drawer-filters rune-drawer-footer" aria-label="Rune filters"></footer></section>`;
    }
    const entries = runeDrawerItems(state, hero, this.runeSlot, this.runeFilter as 'all' | Rune['set']);
    const current = state.runes.find(value => value.id === runeSlots(hero)[this.runeSlot - 1]);
    const chosen = entries.find(value => value.id === this.runeItem) ?? current ?? entries[0];
    if (this.runeItem !== (chosen?.id ?? '')) this.runeItem = chosen?.id ?? '';
    const cards = entries.map(rune => {
      const owner = state.roster.find(value => runeSlots(value).includes(rune.id));
      return `<button type="button" class="gear-drawer-card rune-drawer-card" data-rarity="${rune.rarity}" data-rune-item="${rune.id}" ${control(`rune-item-${rune.id}`)} aria-label="${title(rune.set)} slot ${rune.slot} +${rune.level}"><img src="${asset(runeIcon(rune))}" alt=""><b>+${rune.level}</b><span class="gear-pips">${'◆'.repeat(raritySchema.options.indexOf(rune.rarity) + 1)}</span><small>${title(rune.set)}</small>${rune.locked ? '<i class="px-lock" aria-label="Locked"></i>' : ''}${owner ? `<span class="gear-card-avatar" title="Worn by ${esc(shortName(owner.id))}">${this.heroAvatar(owner.id, 19)}</span>` : ''}</button>`;
    }).join('');
    const owner = chosen && state.roster.find(value => runeSlots(value).includes(chosen.id));
    const before = displayPower(state, hero);
    const projected = chosen ? { ...hero, runes: [...runeSlots(hero)] as NonNullable<LoadoutHero['runes']> } : hero;
    if (chosen && projected.runes) projected.runes[this.runeSlot - 1] = chosen.id;
    const delta = chosen ? displayPower(state, projected) - before : 0;
    const counts = activeRuneSets(state, projected);
    const detail = chosen ? `<div class="rune-detail"><div class="rune-detail-head"><img src="${asset(runeIcon(chosen))}" alt=""><div><h3>${title(chosen.set)} · Slot ${chosen.slot}</h3><small>${title(chosen.rarity)} +${chosen.level} · ${'◆'.repeat(raritySchema.options.indexOf(chosen.rarity) + 1)}</small><p>${owner ? `Worn by ${esc(shortName(owner.id))}` : 'In bag'}${chosen.locked ? ' · Locked' : ''}</p></div></div><strong>${this.runeStat(chosen.main.stat, runeMainValue(chosen))}</strong><h4>Substats</h4><ul>${chosen.subs.map(sub => `<li>${this.runeStat(sub.stat, sub.value)} <small>${'◆'.repeat(sub.rolls)}</small></li>`).join('') || '<li>None yet</li>'}</ul><p>${title(chosen.set)} ${counts[chosen.set]}/4 · 2pc ${counts[chosen.set] >= 2 ? 'active' : 'inactive'} · 4pc ${counts[chosen.set] >= 4 ? 'active' : 'inactive'}</p><small>2pc ${this.runeBonusText(CONFIG.runes.sets[chosen.set].two)}<br>4pc ${this.runeBonusText(CONFIG.runes.sets[chosen.set].four)}</small><p>Power ${delta >= 0 ? '+' : ''}${delta} for this hero</p><div class="gear-actions">${button('rune-equip', 'Equip', 'data-action="rune-equip"', { disabled: current?.id === chosen.id })}${button('rune-remove', 'Remove', 'data-action="rune-remove"', { disabled: current?.id !== chosen.id })}${button('rune-lock', chosen.locked ? 'Unlock' : 'Lock', 'data-action="rune-lock"')}${button('rune-enhance-open', 'Enhance', 'data-action="rune-enhance-open"', { disabled: chosen.level >= 15 })}${button('rune-salvage', 'Salvage', 'data-action="rune-salvage"', { disabled: chosen.locked || !!owner })}</div></div>` : '<p>Choose a rune.</p>';
    const filters = ['all', ...runeSetSchema.options].map(set => button(`rune-filter-${set}`, title(set), `data-rune-filter="${set}"`, { selected: this.runeFilter === set })).join('');
    const selector = [1, 2, 3, 4, 5, 6].map(slot => button(`rune-select-${slot}`, String(slot), `data-rune-select="${slot}"`, { selected: this.runeSlot === slot })).join('');
    this.updateDrawerMarkup(this.main.querySelector<HTMLElement>('.hero-gear-underlay')!, this.heroLoadout(state, hero)[0]);
    this.updateDrawerMarkup(this.main.querySelector<HTMLElement>('#rune-drawer-title')!, `Slot ${this.runeSlot} runes <small>${entries.length} · Bag ${state.runes.length}/${CONFIG.runes.inventoryCap}</small>`);
    const grid = this.main.querySelector<HTMLElement>('.gear-drawer-grid')!;
    const scrollKey = `runes-${hero.id}-${this.runeSlot}-${this.runeFilter}`;
    if (grid.dataset.scroll !== scrollKey) {
      grid.dataset.scroll = scrollKey;
      grid.scrollTop = 0;
    }
    this.updateDrawerMarkup(grid, cards || '<p class="gear-empty">No matching runes.</p>');
    for (const card of grid.querySelectorAll<HTMLElement>('[data-rune-item]')) {
      const pressed = String(card.dataset.runeItem === this.runeItem);
      if (card.getAttribute('aria-pressed') !== pressed) card.setAttribute('aria-pressed', pressed);
    }
    this.updateDrawerMarkup(this.main.querySelector<HTMLElement>('.gear-drawer-detail')!, detail);
    this.updateDrawerMarkup(this.main.querySelector<HTMLElement>('.gear-drawer-filters')!, `<div class="rune-slot-selector" role="group" aria-label="Rune slot"><small>Slot</small>${selector}</div><div class="rune-set-filters" role="group" aria-label="Rune set filters">${filters}</div>`);
  }
  private runeEnhanceScreen(state: ManagementSnapshot): [string,string] {
    const rune = state.runes.find(value => value.id === this.runeItem)!;
    const maxed = rune.level >= 15, next = rune.level + 1, cost = runeEnhanceCost(rune), rate = runeEnhanceRate(next);
    const picker = this.runePicker ? `<div class="gear-modal-shade"><section class="gear-panel gear-enhance-modal" role="dialog" aria-modal="true" aria-label="Select rune enhancement target" tabindex="-1"><h3>SELECT DESIRED LEVEL</h3><div class="gear-targets">${ENHANCE_TARGETS.map(target => button(`rune-target-${target}`,`+${target}`,`data-action="rune-target" data-value="${target}"`,{selected:this.runeTarget===target,disabled:target<=rune.level})).join('')}</div><p>Estimated cost: ${fmt(expectedRuneEnhanceCost(rune,this.runeTarget))} G</p><footer>${button('rune-cancel','Cancel','data-action="rune-cancel"')}${button('rune-auto','Auto Enhance','data-action="rune-auto"',{primary:true})}</footer></section></div>` : '';
    const result = this.runeResult ? `<div class="gear-modal-shade"><section class="gear-panel gear-enhance-modal" role="dialog" aria-modal="true" aria-label="Rune enhancement result" tabindex="-1"><h3>ENHANCEMENT RESULT</h3><p>+${this.runeResult.from} → +${this.runeResult.to}</p><p>${this.runeResult.attempts} attempts · ${this.runeResult.successes} successes · ${this.runeResult.failures} failures</p><p>${fmt(this.runeResult.goldSpent)} gold spent</p><p>Substats: ${rune.subs.map(sub => this.runeStat(sub.stat,sub.value)).join(' · ') || 'None'}</p><p>${({ target: 'Reached target level', gold: 'Stopped: not enough gold', max: 'Reached max level', safety: 'Stopped: attempt cap' } as Record<string,string>)[this.runeResult.stop] ?? title(this.runeResult.stop)}</p>${button('rune-result-close','Close','data-action="rune-result-close"',{primary:true})}</section></div>` : '';
    const hero = state.roster.find(value => value.id === this.selectedHero);
    return [`<div class="hero-gear-underlay" inert>${this.heroLoadout(state, hero)[0]}</div><section class="gear-enhance-screen gear-panel" aria-label="Rune enhancement" tabindex="-1"><header>${button('rune-enhance-back','‹ Runes','data-action="rune-enhance-back"')}<h2>Rune Enhancement</h2><span>Gold ${fmt(state.gold)}</span></header><div class="gear-enhance-art" data-rarity="${rune.rarity}"><img src="${asset(runeIcon(rune))}" alt=""><b>+${rune.level}</b></div><h3>${title(rune.set)} · Slot ${rune.slot}</h3><strong class="gear-enhance-level">${maxed?'MAX':`+${rune.level} → +${next}`}</strong><p class="gear-enhance-rate" data-rate="${rate>=.75?'high':rate>=.6?'mid':'low'}">${maxed?'Maximum level':`Success Rate: ${Math.round(rate*100)}%`}</p><p>Failed attempts cost gold and keep the level.</p><div class="gear-enhance-stats gear-panel"><h3>Main stat</h3><strong>${this.runeStat(rune.main.stat,runeMainValue(rune))} → ${this.runeStat(rune.main.stat,runeMainValue(rune,next))}</strong>${CONFIG.runes.milestones.includes(next)?`<p class="px-green">New substat or substat roll at +${next}</p>`:`<p class="px-muted">Next substat roll at +${CONFIG.runes.milestones.find(level => level > rune.level) ?? 15}</p>`}<h3>Substats</h3><ul class="rune-sub-list">${rune.subs.map(sub => `<li>${this.runeStat(sub.stat,sub.value)} <small>${'◆'.repeat(sub.rolls)}</small></li>`).join('') || '<li>None yet</li>'}</ul></div><footer>${button('rune-picker','Auto Enhance','data-action="rune-picker"',{disabled:maxed})}${button('rune-enhance-one',maxed?'MAX':`Enhance · ${fmt(cost)} G`,'data-action="rune-enhance-one"',{primary:true,disabled:maxed||state.gold<cost})}</footer>${picker}${result}</section>`,''];
  }

  private heroDossier(state: ManagementSnapshot, entry: HeroEntry): string {
    const narrow = this.root.dataset.preset === '960';
    const { hero, rarity, power } = entry;
    const tabLabel: Record<HeroTab, string> = { items: 'Items', runes: 'Runes', skills: 'Skills', levelUp: 'Level Up', evolve: 'Evolve', stats: 'Stats' };
    const tabs = heroTabs.map(tab => `<button type="button" role="tab" id="hero-tab-${tab}" aria-controls="hero-tab-content" aria-selected="${this.heroDetailTab === tab}" tabindex="${this.heroDetailTab === tab ? 0 : -1}" ${control('open-'+tab)} data-hero-detail="${tab}">${tabLabel[tab]}</button>`).join('');
    const equipped = GEAR_SLOTS.filter(slot => hero.equipment[slot]).length;
    const pane = (this.heroDetailTab === 'levelUp' || this.heroDetailTab === 'evolve') ? this.progressionScreen(state, hero, this.heroDetailTab) : this.heroDetailTab === 'stats' ? this.heroStatsTab(state, hero) : this.heroDetailTab === 'runes' ? this.runeTab(state, hero) : this.heroDetailTab === 'skills'
      ? this.skillScreen(state, hero) : `<div class="hero-gear-layout"><section>${this.heroStatsTab(state, hero)}</section><section><div class="stat-heading"><h3>Equipment</h3><span>${equipped} / ${GEAR_SLOTS.length}</span></div>
        <div class="hero-items">${GEAR_SLOTS.map(slot => this.gearSlot(state, hero, slot, true)).join('')}</div>
        <div class="hero-gear-actions">${button('quick-equip', 'Use best', 'data-action="quick-equip"', { aria: 'Use best free gear for this hero. Does not take gear from other heroes.' })}
        ${button('unequip-all', 'Unequip all', 'data-action="unequip-all"', { disabled: equipped === 0 })}
        ${button('hero-stash', `Bag ${state.inventory.length}/${CONFIG.gear.inventoryCap}`, 'data-gear-page="stash"', { icon: 'chest' })}${button('hero-upgrades', 'Enhance list', 'data-gear-page="upgrades"')}</div>
        ${this.gearNote && this.gearNoteHero === hero.id ? `<p class="px-green" role="status">${esc(this.gearNote)}</p>` : '<p class="px-muted">Uses free items and this hero’s gear only.</p>'}</section></div>`;
    const xpNeeded = Math.round(CONFIG.growth.xpToNext.a * hero.level ** CONFIG.growth.xpToNext.p);
    return `<section class="hero-detail"><article class="hero-profile" ${heroFrameStyle(rarity)}>
      <div class="hero-stage"><span class="hero-tier">${title(rarity)}</span>
        ${this.portrait(hero.id, this.portraitScale(hero.id, narrow ? 122 : 176, narrow ? 94 : 138))}
        <span class="profile-stars">${esc(heroRankLabel(hero.level, hero.evolve))}</span></div>
      <div class="profile-data"><h2>${esc(entry.name)}</h2><div>${roleBadge(getPartyHeroDefinition(hero.id).role)} ${title(heroConfig(hero.id).role)} · ${esc(heroRankLabel(hero.level, hero.evolve))}</div>
      <small>${hero.level < CONFIG.growth.levelCap ? fmt(hero.xp)+' / '+fmt(xpNeeded)+' XP' : 'Max level'}</small>
      <div class="profile-power">Power <b>${fmt(power)}</b>${this.powerChange(hero.id)}</div></div></article>
      <div class="hero-dossier gear-panel"><header class="dossier-toolbar"><div class="hero-tabs" role="tablist" aria-label="Hero details">${tabs}</div>
      <div class="hero-actions">${!state.partyIds.includes(hero.id) && !state.deployedPartyIds.includes(hero.id) ? button('hero-release','Release…','data-action="hero-release"') : ''}</div></header><section class="hero-pane" data-control="hero-pane" role="tabpanel" id="hero-tab-content" aria-labelledby="hero-tab-${this.heroDetailTab}" tabindex="0" data-scroll="pane-${hero.id}-${this.heroDetailTab}">${pane}</section></div></section>`;
  }

  private heroLoadout(state: ManagementSnapshot, equipHero?: LoadoutHero): [string, string] {
    const matches = (id: string) => (this.heroRoleFilter === 'all' || getPartyHeroDefinition(id).role === this.heroRoleFilter)
      && (this.heroRarityFilter === 'all' || heroConfig(id).rarity === this.heroRarityFilter);
    const entries = state.roster.map(hero => ({ id: hero.id, hero, level: hero.level, name: shortName(hero.id),
      rarity: heroConfig(hero.id).rarity, power: displayPower(state,hero) }));
    const sorted = sortedHeroes(entries.filter(entry => matches(entry.id)), state.partyIds);
    const total = entries.reduce((sum, e) => sum + (state.partyIds.includes(e.id) ? e.power : 0), 0);
    const entry = equipHero ? entries.find(value => value.id === equipHero.id) : selectedEntry(sorted, this.selectedHero);
    if (!equipHero) this.selectedHero = entry?.id ?? '';
    const cards = sorted.map(entry => this.rosterCard(entry, state.partyIds)).join('');
    const locked = CONFIG.heroes.filter(h => matches(h.id) && !state.roster.some(owned => owned.id === h.id)).map(h =>
      `<button type="button" class="hero-card locked-card" ${heroFrameStyle(h.rarity)} data-locked-hero="${h.id}" ${control('locked-'+h.id)}>
       <span class="card-scene"><small>${title(h.rarity)}</small>${this.portrait(h.id,this.portraitScale(h.id,76,52))}</span><span class="card-name">${esc(shortName(h.id))}</span><span>How to recruit</span></button>`).join('');
    const filters = this.dropdown('hero-role','Role',[{value:'all',label:'All roles'}, ...['tank','dps','support'].map(value => ({value,label:title(value)}))],this.heroRoleFilter,110)
      + this.dropdown('hero-rarity','Rarity',[{value:'all',label:'All rarities'}, ...raritySchema.options.map(value => ({value,label:title(value)}))],this.heroRarityFilter,120);
    const help = "Power is a quick estimate from final stats: attack × speed, HP and defence, boosted by skill rank. Higher is generally stronger; it doesn't change combat.";
    const detail = entry ? this.heroDossier(state, entry) : '<p>No owned heroes match these filters.</p>';
    const book = `<section class="hero-book"><header class="book-heading"><h2>Heroes</h2>${this.detailsOpener === 'formation' ? button('details-close','Back to Formation','data-details-close') : ''}
      <span>Formation Power <b>${fmt(total)}</b></span>${button('hero-power-help','?',`data-help-toggle data-help="${esc(help)}"`,{aria:'About Power'})}</header>
      ${detail}<div class="roster-toolbar"><h3>Roster</h3><small>${state.roster.length} / ${CONFIG.heroes.length} owned</small>${filters}<span class="roster-order" title="Formation heroes first, then highest Power">Order: Formation → Power</span></div>
      <div class="hero-shelf"><section class="hero-strip" data-scroll="hero-strip" aria-label="Hero roster" data-control="roster-strip" tabindex="0">${cards}${locked}</section><input class="roster-rail" aria-label="Scroll hero roster" data-control="roster-rail" type="range" min="0" max="100" value="0"></div></section>`;
    if (this.skillReview && entry) return [`<div inert class="hero-backdrop">${book}</div>${this.skillScreen(state, entry.hero, true)}`, ''];
    if (this.evolveReview && entry && this.evolveReview.action.heroId === entry.id) return [`<div inert class="hero-backdrop">${book}</div>${renderEvolveConfirm(state, entry.hero, this.progressionIcons())}`, ''];
    return [book, ''];
  }

  private resetGearSubstate(): void {
    this.stashSalvageReview = '';
    this.bulkSalvageOpen = false;
    this.bulkSalvageIds = [];
    this.upgradesEnhanceFeedback = null;
  }
  private visibleStashItems(state: ManagementSnapshot): GearItem[] {
    const filtered = state.inventory.filter(gear =>
      (this.slotFilter === 'all' || gear.slot === this.slotFilter)
      && (this.rarityFilter === 'all' || gear.rarity === this.rarityFilter)
      && (this.ownerFilter === 'all' || state.roster.find(hero => hero.id === this.ownerFilter)?.equipment[gear.slot] === gear.id));
    return sortStashItems(filtered, this.stashSort);
  }
  private nextStashSelection(state: ManagementSnapshot, removedIds: ReadonlySet<string>): string {
    const visible = this.visibleStashItems(state);
    const index = visible.findIndex(item => item.id === this.selectedGear);
    const after = index >= 0 ? visible.slice(index + 1).find(item => !removedIds.has(item.id)) : undefined;
    if (after) return after.id;
    const before = index > 0 ? [...visible.slice(0, index)].reverse().find(item => !removedIds.has(item.id)) : undefined;
    if (before) return before.id;
    return visible.find(item => !removedIds.has(item.id))?.id ?? '';
  }
  private refreshBulkSalvagePin(state: ManagementSnapshot): void {
    const preview = bulkSalvageCandidates(state.inventory, state.roster, this.bulkSalvagePreset, this.bulkSalvageLevelZeroOnly);
    this.bulkSalvageIds = preview.items.map(item => item.id);
    this.bulkSalvageRevision = state.revision;
  }
  private bulkSalvagePreview(state: ManagementSnapshot) {
    const pinned = new Set(this.bulkSalvageIds);
    const pool = state.inventory.filter(item => pinned.has(item.id));
    return bulkSalvageCandidates(pool, state.roster, this.bulkSalvagePreset, this.bulkSalvageLevelZeroOnly);
  }
  private bulkSalvageModal(state: ManagementSnapshot): string {
    const preview = this.bulkSalvagePreview(state);
    const presets: readonly { value: BulkSalvagePreset; label: string }[] = [
      { value: 'common', label: 'Common' },
      { value: 'rare', label: 'Rare & below' },
      { value: 'epic', label: 'Epic & below' },
    ];
    const presetButtons = presets.map(option =>
      button(`bulk-preset-${option.value}`, option.label, `data-bulk-preset="${option.value}"`, { selected: this.bulkSalvagePreset === option.value })).join('');
    const includedTiers: BulkSalvagePreset[] = this.bulkSalvagePreset === 'common' ? ['common'] : this.bulkSalvagePreset === 'rare' ? ['common', 'rare'] : ['common', 'rare', 'epic'];
    const breakdown = includedTiers.map(tier =>
      `<span class="bulk-salvage-tier">${rarityText(tier, title(tier))} <b>${preview.byRarity[tier]}</b></span>`).join('');
    const confirmLabel = preview.items.length ? `Salvage ${preview.items.length} · +${fmt(preview.totalGold)} G` : 'Salvage 0 items';
    return `<div class="gear-modal-shade"><section class="gear-panel bulk-salvage-modal" role="dialog" aria-modal="true" aria-labelledby="bulk-salvage-title" tabindex="-1">
      <h3 id="bulk-salvage-title">Bulk Salvage Unused Gear</h3>
      <p class="bulk-salvage-protect">Equipped and locked items are always protected.</p>
      <div class="bulk-salvage-presets" role="group" aria-label="Salvage rarity preset">${presetButtons}</div>
      <div class="bulk-salvage-guard">${toggle('bulk-salvage-lv0', 'bulk-salvage-lv0', this.bulkSalvageLevelZeroOnly, '+0 only (protect enhanced +1+)', 'Only salvage +0 unenhanced gear')}</div>
      <div class="bulk-salvage-summary">
        <div class="bulk-salvage-row"><span>Eligible items</span><b>${plural(preview.items.length, 'item')}</b></div>
        <div class="bulk-salvage-breakdown">${breakdown}</div>
        <div class="bulk-salvage-row bulk-salvage-payout"><span>Total gold payout</span><b>${icon('gold')} +${fmt(preview.totalGold)} G</b></div>
      </div>
      <footer class="bulk-salvage-actions">
        ${button('bulk-salvage-cancel', 'Cancel', 'data-action="bulk-salvage-cancel"')}
        ${button('bulk-salvage-confirm', confirmLabel, 'data-action="bulk-salvage-confirm"', { primary: true, disabled: preview.items.length === 0 })}
      </footer>
    </section></div>`;
  }

  private gearInspector(state: ManagementSnapshot, item: ManagementSnapshot['inventory'][number] | undefined, withCompare: boolean): string {
    if (!item) return `<section class="gear-panel gear-stash-inspector"><p class="px-muted">Select gear to inspect it.</p></section>`;
    const owner = this.ownerOf(state, item.id), cost = upgradeCost(item);
    const maxed = item.level >= CONFIG.gear.upgrade.maxLevel;
    const lockCount = state.inventory.filter(value => value.locked).length;
    if (withCompare) {
      const payout = salvageGold(item);
      const canSalvage = !owner && !item.locked;
      const review = this.stashSalvageReview === item.id && canSalvage;
      const footer = review
        ? `<div class="stash-salvage-confirm"><p>Salvage ${esc(itemTitle(item))} +${item.level} for <b>${fmt(payout)} G</b>?</p><div class="px-insp-foot stash-confirm-foot">${button('stash-salvage-cancel', 'Cancel', 'data-action="stash-salvage-cancel"')}${button('stash-salvage-confirm', 'Confirm salvage', 'data-action="stash-salvage-confirm"', { primary: true })}</div></div>`
        : `<div class="px-insp-foot stash-insp-foot">${button('manage-item', 'Compare / manage', 'data-action="manage-item"', { primary: true })}${button('stash-salvage', `Salvage · ${fmt(payout)} G`, 'data-action="stash-salvage"', { disabled: !canSalvage })}</div>`;
      return `<section class="gear-panel gear-stash-inspector" aria-label="Gear details"><div class="px-insp-scroll" data-scroll="gear-inspector">
        <h3>${rarityText(item.rarity, itemTitle(item))}</h3><p>${icon(SLOT_ICON[item.slot]!)} Lv ${item.level} · ${owner ? esc(shortName(owner.id)) : 'In stash'}${item.acquiredAt.source === 'starter' ? ' · Starter kit' : ''}</p>
        <p>${this.itemStatLine(item)}</p><p class="px-muted">${maxed ? 'Max level' : `Next level · ×${(1 + CONFIG.gear.upgrade.mainPerLevel * (item.level + 1)).toFixed(2)} stats`}</p>
        <p class="stash-lock-row">${button('gear-lock', item.locked ? 'Unlock gear' : 'Lock gear', `data-gear-lock="${!!item.locked}"`, { disabled: !item.locked && lockCount >= state.lockMax })} <span>${lockCount}/${state.lockMax} locked</span></p></div>${footer}</section>`;
    }
    const partySlot = owner ? state.partyIds.indexOf(owner.id) : -1;
    const partyBadge = partySlot >= 0 ? `<span class="px-urow-party" data-party="true">F${partySlot + 1}</span>` : owner ? '<span class="px-urow-party" data-party="false">Bench</span>' : '';
    const next = Math.min(CONFIG.gear.upgrade.maxLevel, item.level + 1);
    const rate = maxed ? 0 : enhanceRate(next);
    const rateTone = rate >= 0.75 ? 'high' : rate >= 0.6 ? 'mid' : 'low';
    const fb = this.upgradesEnhanceFeedback && this.upgradesEnhanceFeedback.gearId === item.id ? this.upgradesEnhanceFeedback : null;
    const statPreview = maxed
      ? `<div class="upgrades-stat-box"><small class="px-muted">Current stats</small><p class="upgrades-stat-current">${this.itemStatLine(item)}</p></div><p class="gear-enhance-rate" data-rate="high">Maximum level</p>`
      : `<div class="upgrades-stat-box"><small class="px-muted">Next level (+${item.level} → +${next})</small><p class="upgrades-stat-current">${this.itemStatLine(item)}</p><p class="upgrades-stat-next">→ ${this.itemStatLine({ ...item, level: next })}</p></div><p class="gear-enhance-rate" data-rate="${rateTone}">Success Rate: ${Math.round(rate * 100)}%</p>`;
    const feedbackHtml = fb
      ? `<p class="upgrades-feedback" data-outcome="${fb.success ? 'success' : 'fail'}" role="status">${fb.success ? `Enhanced! +${fb.from} → +${fb.to} (−${fmt(fb.cost)} G)` : `Failed · stayed +${fb.from} (−${fmt(fb.cost)} G)`}</p>`
      : '';
    return `<section class="gear-panel gear-stash-inspector" aria-label="Gear details"><div class="px-insp-scroll" data-scroll="gear-inspector">
      <h3>${rarityText(item.rarity, itemTitle(item))}</h3><p class="upgrades-insp-meta">${icon(SLOT_ICON[item.slot]!)} +${item.level}/${CONFIG.gear.upgrade.maxLevel} · ${owner ? esc(shortName(owner.id)) : 'In stash'} ${partyBadge}</p>
      ${statPreview}${feedbackHtml}</div><div class="px-insp-foot upgrades-insp-foot">${button('upgrade-inline', maxed ? 'MAX' : `Enhance · ${fmt(cost)} G`, 'data-action="upgrade-inline"', { disabled: state.gold < cost || maxed, primary: true })}${button('upgrade-details', 'Auto / details', 'data-action="upgrade-details"')}</div></section>`;
  }
  /** Stash (§7.2): three dropdown filters, 40×40 slot grid, chest-choice cards, gear inspector. */
  private stash(state: ManagementSnapshot): [string, string] {
    const choices = state.pendingChoice ?? [];
    const owners: Choice[] = [{ value: 'all', label: 'All stash' }, ...state.roster.map(hero => ({ value: hero.id, label: shortName(hero.id) }))];
    const visible = this.visibleStashItems(state);
    const item = visible.find(value => value.id === this.selectedGear) ?? visible[0];
    this.selectedGear = item?.id ?? '';
    if (this.stashSalvageReview && this.stashSalvageReview !== this.selectedGear) this.stashSalvageReview = '';
    const unusedUnlocked = state.inventory.filter(gear => !this.ownerOf(state, gear.id) && !gear.locked).length;
    const slots = visible.map(gear => { const by = this.ownerOf(state, gear.id);
      return `<button type="button" class="px-slot${this.selectedGear === gear.id ? ' px-sel' : ''}" data-rarity="${gear.rarity}" ${control(`gear-${gear.id}`)} data-gear="${gear.id}" aria-pressed="${this.selectedGear === gear.id}" aria-label="${esc(`${gear.rarity} ${gear.slot}, level ${gear.level}${by ? `, on ${heroName(by.id)}` : ''}`)}">${shape(gear.rarity)}${icon(SLOT_ICON[gear.slot] ?? 'chest')}${gear.level ? `<span class="px-count">+${gear.level}</span>` : ''}${gear.locked ? '<i class="px-lock" aria-label="Locked"></i>' : ''}${by ? '<i class="px-worn"></i>' : ''}</button>`; }).join('');
    const score = (gear: { stats: { hp: number; atk: number; def: number; hpPct: number; atkPct: number; speedPct: number; critChance?: number; critDamage?: number } }) => gear.stats.hp / 8 + gear.stats.atk + gear.stats.def + 100 * (gear.stats.hpPct + gear.stats.atkPct + gear.stats.speedPct + (gear.stats.critChance ?? 0) + (gear.stats.critDamage ?? 0) * 0.25);
    const pair = choices[0];
    const pending = pair ? `<section class="px-chest" aria-label="Chest choice"><div class="px-heading"><h3>CHEST: PICK 1 OF 2</h3>${choices.length > 1 ? `<span class="px-muted">${choices.length - 1} more waiting</span>` : ''}</div><div class="px-chest-cards">${pair.map((gear, index) => {
      const better = score(gear) >= score(pair[1 - index] ?? gear);
      return `<div class="px-chest-card" data-rarity="${gear.rarity}">${shape(gear.rarity)}${icon(SLOT_ICON[gear.slot] ?? 'chest')}${rarityText(gear.rarity, `${gear.rarity.toUpperCase()} ${gear.slot}`)}${button(`choose-${index}`, `Keep ${index + 1}`, `data-action="choose-${index}"`, { primary: better })}</div>`; }).join('')}</div></section>` : '';
    const fortuneLimit = CONFIG.v14.fortune.legendaryEvery > 0 ? 100 : 0;
    const fortune = fortuneLimit > 0 ? `<section class="px-v2-fortune"><b>Fortune</b><span>in ${Math.max(0, fortuneLimit - (state.gearFortune ?? 0))}</span><div><i style="width:${Math.min(100, Math.round((state.gearFortune ?? 0) * 100 / fortuneLimit))}%"></i></div><small>${state.gearFortune ?? 0}/${fortuneLimit}</small></section>` : '';
    const sortOptions: readonly Choice[] = [
      { value: 'score', label: 'Sort: Score' },
      { value: 'rarity', label: 'Sort: Rarity' },
      { value: 'level', label: 'Sort: Level' },
      { value: 'newest', label: 'Sort: Newest' },
    ];
    const body = `<header class="stash-header"><h2>Stash</h2><span class="stash-bag-count">Bag <b>${state.inventory.length}/${CONFIG.gear.inventoryCap}</b> · ${unusedUnlocked} unused</span>${button('stash-bulk-salvage', 'Salvage unused…', 'data-action="open-bulk-salvage"', { disabled: unusedUnlocked === 0 })}</header>${fortune}<section class="gear-collection"><div class="gear-collection-list"><div class="px-filters">${this.dropdown('slot', 'Slot', ['all', 'weapon', 'armor', 'charm'].map(value => ({ value, label: value === 'all' ? 'All slots' : value })), this.slotFilter, 96, 'data-filter="slot"')}`
      + `${this.dropdown('rarity', 'Rarity', [{ value: 'all', label: 'All rarity' }, ...CONFIG.rarity.order.map(value => ({ value, label: value, rarity: value }))], this.rarityFilter, 96, 'data-filter="rarity"')}${this.dropdown('owner', 'Owner', owners, this.ownerFilter, 128, 'data-filter="owner"')}${this.dropdown('stash-sort', 'Sort', sortOptions, this.stashSort, 132, 'data-filter="sort"')}</div>`
      + `<div class="gear-scroller" data-scroll="stash">${pending}<div class="px-grid">${slots}</div>${slots ? '' : `<p class="px-muted px-empty-grid">${state.inventory.length ? 'No matching gear.' : 'No gear yet. Defeat a wave.'}</p>`}</div></div>${this.gearInspector(state, item, true)}</section>`;
    const wrapped = this.bulkSalvageOpen ? `<div class="stash-shell" inert>${body}</div>${this.bulkSalvageModal(state)}` : body;
    return [wrapped,
      `${button('stash-auto-equip', 'Auto-equip party', 'data-action="auto-equip"')}${button('back-gear', 'Back to Heroes', 'data-gear-page="loadouts"')}<p class="px-muted">${state.inventory.length}/${CONFIG.gear.inventoryCap} items</p>`];
  }
  private handleAltarClick(control: string, value?: string): void {
    const state = this.snapshotValue;
    if (!state) return;
    let action: AltarAction | undefined;
    switch (control) {
      case 'release':
      case 'shop':
        this.altarPage = control;
        this.restoreFocusControl = 'altar-' + control;
        break;
      case 'back':
        this.altarPage = null;
        this.restoreFocusControl = 'altar-open';
        break;
      case 'select':
        this.altarHero = value ?? '';
        break;
      case 'review-release':
        action = { type: 'releaseHero', heroId: this.altarHero };
        break;
      case 'refresh':
        action = { type: 'refreshAltar', day: state.altar.day, refresh: state.altar.refresh };
        break;
      case 'buy': {
        const offer = state.altar.offers.find(row => row.id === value);
        if (offer) action = { type: 'buyAltar', day: state.altar.day, refresh: state.altar.refresh, offer: offer.id };
        break;
      }
      case 'cancel':
      case 'confirm': {
        const review = this.altarReview;
        if (!review) return;
        this.altarReview = null;
        this.restoreFocusControl = review.opener;
        if (control === 'confirm') void this.command(review.action, review.revision);
        break;
      }
      default: return;
    }
    if (action && !altarReason(state, state.deployedPartyIds, state.altar, action)) {
      const opener = action.type === 'releaseHero' ? 'altar-review' : action.type === 'refreshAltar' ? 'altar-refresh' : 'altar-buy-' + action.offer;
      this.altarReview = { action, revision: state.revision, opener };
      this.restoreFocusControl = 'altar-cancel';
    }
    this.contentKey = '';
    this.renderContent();
  }

  private altarScreen(state: ManagementSnapshot): [string, string] {
    const shop = this.altarPage === 'shop';
    const panel = `<header class="gear-toolbar altar-toolbar"><h2>Shard Altar</h2>
      ${button('altar-release', 'Release', 'data-altar-control="release"', { selected: !shop })}
      ${button('altar-shop', 'Daily shop', 'data-altar-control="shop"', { selected: shop })}
      ${button('altar-back', 'Back to Recruit', 'data-altar-control="back"')}</header>
      ${shop ? this.altarShop(state) : this.altarRelease(state)}`;
    if (!this.altarReview) return [panel, ''];
    const { action } = this.altarReview;
    const reason = altarReason(state, state.deployedPartyIds, state.altar, action);
    let heading: string, detail: string, price: string, confirm: string;
    if (action.type === 'releaseHero') {
      heading = `Release ${shortName(action.heroId)}?`;
      detail = 'Permanently remove this hero, including their levels, evolution and skill ranks.';
      price = altarYield(action.heroId);
      confirm = 'Confirm release';
    } else if (action.type === 'buyAltar') {
      heading = `Buy ${altarOfferNames[action.offer]}?`;
      const cost = CONFIG.shardAltar.prices[action.offer];
      detail = reason ? '' : `You’ll have ${fmt(state.shards - cost.shards)} shards and ${fmt(state.gold - cost.gold)} gold left.`;
      price = altarPrice(action.offer);
      confirm = 'Confirm purchase';
    } else {
      heading = 'Refresh the shop?';
      detail = 'Replace the current selection and restock the new shelf.';
      price = `${fmt(CONFIG.shardAltar.refreshGold)} gold`;
      confirm = 'Confirm refresh';
    }
    return [`<div inert>${panel}</div><div class="star-overlay"><section class="gear-panel star-confirm" role="dialog" aria-modal="true" aria-label="${esc(heading)}">
      <h3>${esc(heading)}</h3>${detail ? `<p>${detail}</p>` : ''}<div class="star-price">${price}</div>
      <div>${button('altar-cancel', 'Cancel', 'data-altar-control="cancel"')}${button('altar-confirm', confirm, 'data-altar-control="confirm"', { primary: true, disabled: !!reason })}</div>
      ${reason ? `<p class="star-reason">${esc(reason)}</p>` : ''}</section></div>`, ''];
  }

  private altarRelease(state: ManagementSnapshot): string {
    const bench = state.roster.filter(hero => !state.partyIds.includes(hero.id) && !state.deployedPartyIds.includes(hero.id));
    const visible = bench.filter(hero => this.altarFilter === 'all' || heroConfig(hero.id).rarity === this.altarFilter);
    const selected = visible.find(hero => hero.id === this.altarHero) ?? visible[0];
    this.altarHero = selected?.id ?? '';
    const filter = this.dropdown('altar-rarity', 'Bench rarity', [{ value: 'all', label: 'All rarities' },
      ...raritySchema.options.map(value => ({ value, label: title(value), rarity: value }))], this.altarFilter, 154);
    const rows = visible.map(hero => {
      const rarity = heroConfig(hero.id).rarity;
      return `<button type="button" class="altar-row" data-altar-control="select" data-value="${hero.id}" ${control('altar-hero-' + hero.id)} aria-pressed="${selected?.id === hero.id}">
        <span class="altar-face" ${heroFrameStyle(rarity)}>${this.heroAvatar(hero.id, 40)}</span>
        <span><b>${esc(shortName(hero.id))}</b><small>${rarityText(rarity, title(rarity))} · ${esc(heroRankLabel(hero.level, hero.evolve))}</small></span>
        <span class="altar-yield">${altarYield(hero.id)}</span></button>`;
    }).join('');
    let preview = '<p>Select a bench hero to preview their release.</p>';
    if (selected) {
      const reason = altarReason(state, state.deployedPartyIds, state.altar, { type: 'releaseHero', heroId: selected.id });
      preview = `<div class="altar-scene" ${heroFrameStyle(heroConfig(selected.id).rarity)}>${this.portrait(selected.id, this.portraitScale(selected.id, 190, this.layoutPreset === '960' ? 88 : 132))}</div>
        <h3>${esc(shortName(selected.id))}</h3><p>${rarityText(heroConfig(selected.id).rarity, title(heroConfig(selected.id).rarity))} · ${esc(heroRankLabel(selected.level, selected.evolve))}</p>
        <div class="star-price">${altarYield(selected.id)}</div>
        ${reason ? `<p class="star-reason">${esc(reason)}</p>` : ''}
        ${button('altar-review', 'Review release', 'data-altar-control="review-release"', { primary: true, disabled: !!reason })}`;
    }
    return `<div class="altar-bench"><section class="gear-panel"><header><h3>Bench heroes</h3>${filter}</header>
      <div class="gear-scroller altar-list" data-scroll="altar-${this.altarFilter}">${rows || '<p>No bench heroes match this filter.</p>'}</div></section>
      <section class="gear-panel altar-preview">${preview}</section></div>`;
  }

  private altarShop(state: ManagementSnapshot): string {
    const cards = state.altar.offers.map(offer => {
      const action: AltarAction = { type: 'buyAltar', day: state.altar.day, refresh: state.altar.refresh, offer: offer.id };
      const reason = altarReason(state, state.deployedPartyIds, state.altar, action);
      const art = offer.id === 'tome' ? '<i class="altar-tome"></i>' : offer.id === 'ticket' ? '<i class="ticket-icon"></i>' : this.portrait('priest', 2);
      return `<article class="gear-panel altar-offer"><div class="altar-scene" aria-hidden="true">${art}</div>
        <h3>${altarOfferNames[offer.id]}</h3><p>${offer.stock} in stock</p><div class="star-price">${altarPrice(offer.id)}</div>
        ${button('altar-buy-' + offer.id, offer.stock ? 'Buy' : 'Sold out', `data-altar-control="buy" data-value="${offer.id}"`, { primary: true, disabled: !!reason })}
        ${offer.stock && reason ? `<small class="star-reason">${esc(reason)}</small>` : ''}</article>`;
    }).join('');
    return `<div class="altar-shelf-head"><p>New stock at 00:00 UTC</p>
      ${button('altar-refresh', `Refresh · ${fmt(CONFIG.shardAltar.refreshGold)} gold`, 'data-altar-control="refresh"', { disabled: state.gold < CONFIG.shardAltar.refreshGold })}</div>
      <div class="altar-offers">${cards}</div>`;
  }

  private reviewBulk(): void {
    if (!this.snapshotValue) return;
    this.bulkRevision = this.snapshotValue.revision; this.restoreFocusControl = 'bulk-cancel';
    this.contentKey = ''; this.renderContent();
  }

  private quests(state: ManagementSnapshot): [string, string] {
    const rows = state.quests.rows;
    const groups: QuestGroup[] = ['Newbie', 'Daily', 'Milestones'];
    const tabs = groups.map(group => {
      const ready = rows.filter(row => row.group === group && row.status === 'Claim').length;
      return button('quests-' + group, group, `data-quest-group="${group}"`, { selected: this.questGroup === group, pip: ready ? 'gold' : undefined });
    }).join('');
    const list = rows.filter(row => row.group === this.questGroup);
    const description = { Newbie: 'Finish or skip the walkthrough to collect your Elite tickets.', Daily: 'Daily quests renew at 00:00 UTC.', Milestones: 'Claim each achievement once per account.' };
    const rewards = (reward: Reward) => rewardGains(reward).map(gain => {
      const lead = gain.key === 'normal' || gain.key === 'elite' ? `<i class="ticket-icon ${gain.key === 'elite' ? 'elite-ticket' : ''}"></i>` : icon(gainIcon[gain.key]);
      return `<span class="quest-reward">${lead}${esc(gainLabel(gain).slice(1))}</span>`;
    }).join('');
    const cards = list.map(row => `<li class="quest-row" data-status="${row.status}">
      <div><strong>${row.title}</strong><small>${row.status === 'Skipped' ? 'Skipped' : row.value + ' / ' + row.target}</small></div>
      <div class="quest-rewards">${rewards(row.reward)}</div>
      ${row.status === 'Claim' ? button('claim-' + row.id, 'Claim', `data-claim="${row.id}"`, { primary: true, aria: 'Claim ' + row.title }) : `<small class="quest-status">${row.status}</small>`}
    </li>`).join('');
    return [`<h2>Quests</h2><div class="journal"><aside class="journal-index gear-panel"><h3>Quest journal</h3>${tabs}</aside>
      <section class="journal-page gear-panel"><header><h3>${this.questGroup}</h3><p>${description[this.questGroup]}</p></header>
      <ul class="quest-list gear-scroller" data-scroll="quests-${this.questGroup}">${cards}</ul></section></div>`, ''];
  }

  private renderGuide(): void {
    const state = this.snapshotValue;
    const box = this.root.querySelector<HTMLElement>('.guide-hint');
    if (!box || !state) return;
    const step = guideSteps[state.quests.step];
    this.root.querySelector('.guide-target')?.classList.remove('guide-target');
    if (!step || this.closed || this.bulkRevision !== null || this.bulkSalvageOpen) { box.hidden = true; return; }
    const hints = {
      battle: ['home', '.campaign-scene', 'Your party is fighting. Clear a campaign battle to begin.'],
      formation: ['formation', '[data-action="auto-party"]', 'In Formation, apply a preset or assign a hero.'],
      summon: ['recruit', '[data-action="pull-one"]', 'Spend a ticket in Recruit to summon a hero.'],
      equip: ['heroes', '[data-action="equip-selected"], [data-equip-item]:not([aria-pressed="true"]), [data-loadout-slot="weapon"]', 'In Heroes → Items, choose a slot and equip an item.'],
      journal: ['quests', '', 'Open Quests to see your rewards.'],
      claim: ['quests', '[data-claim], [data-quest-group="Newbie"]', 'Collect a ready reward. Some give Rations for Level Up.'],
      levelUp: ['heroes', '[data-progression-control="next"], [data-hero-detail="levelUp"]', 'In Heroes → Level Up, feed Rations to raise a hero.'],
      evolve: ['heroes', '[data-hero-detail="evolve"]', 'Open Evolve. Each rank uses one of that hero\'s own Stones (from duplicate summons) plus gold.'],
    } as const;
    const [tab, selectors, hint] = hints[step];
    // Prefer the actual action over earlier controls that lead to it.
    const actionTarget = this.tab === tab && selectors
      ? selectors.split(', ').map(selector => this.root.querySelector<HTMLElement>(selector)).find(Boolean)
      : null;
    const target = actionTarget || this.nav.querySelector<HTMLElement>(`[data-tab="${tab}"]`);
    if (!target) { box.hidden = true; return; }
    target.classList.add('guide-target');
    // On Heroes the arrow leads to another tab. Keep the dossier and its confirmation controls usable.
    if (this.tab === 'heroes') { box.hidden = true; return; }
    box.hidden = false;
    const reward = rewardGains(CONFIG.quests.newbie[step]).map(gainLabel).join(' · ');
    const content = `<b>Walkthrough · ${state.quests.step + 1} / ${guideSteps.length}</b><p>${hint}</p>${reward ? `<small class="guide-reward">Reward ${esc(reward)}</small>` : ''}<div>
      ${button('skip-step', 'Skip step', 'data-skip="step"')}${button('skip-guide', 'Skip tutorial', 'data-skip="all"')}</div>`;
    if (box.dataset.step !== step) { box.innerHTML = content; box.dataset.step = step; }
    const root = this.root.getBoundingClientRect(), rect = target.getBoundingClientRect();
    const scale = root.width / this.root.offsetWidth || 1;
    const left = (rect.left - root.left) / scale, right = (rect.right - root.left) / scale;
    const top = (rect.top - root.top) / scale, bottom = (rect.bottom - root.top) / scale;
    const fitsRight = right + box.offsetWidth + 22 <= this.root.offsetWidth;
    const fitsLeft = left >= box.offsetWidth + 22;
    const gap = 14;
    const clamp = (n: number, max: number) => Math.max(8, Math.min(max - 8, n));
    const x = fitsRight ? right + gap : fitsLeft ? left - box.offsetWidth - gap
      : clamp((left + right - box.offsetWidth) / 2, this.root.offsetWidth - box.offsetWidth);
    const above = top > box.offsetHeight + gap;
    const y = fitsRight || fitsLeft ? Math.max(60, clamp((top + bottom - box.offsetHeight) / 2, this.root.offsetHeight - box.offsetHeight))
      : above ? top - box.offsetHeight - gap : bottom + gap;
    box.dataset.arrow = fitsRight ? 'left' : fitsLeft ? 'right' : above ? 'down' : 'up';
    box.style.setProperty('--guide-arrow-y', Math.max(4, Math.min(box.offsetHeight - 28, (top + bottom) / 2 - y - 15)) + 'px');
    box.style.left = x + 'px';
    box.style.top = y + 'px';
  }

  private recruit(state: ManagementSnapshot): [string, string] {
    const selected = this.ticket, balance = ticketBalance(state, selected), cost = state.recruit.cost;
    const meters = state.recruit[selected], epicWindow = CONFIG.gacha.pity.guaranteeEpicPlusEvery;
    const meter = (label: string, remaining: number, total: number, color: string) => `<div class="px-pity-meter"><span>${label}</span><b>Within ${remaining} pulls</b><i><em style="width:${100 * (total - remaining) / total}%;background:${color}"></em></i></div>`;
    const colors = CONFIG.ui.pityMeters.recruit.colors;
    const pity = meter(selected === 'normal' ? 'Epic' : 'Epic+', meters.epicPlus, epicWindow, colors.epicSegment)
      + (meters.legendary !== null ? meter('Legendary', meters.legendary, CONFIG.v14.recruit.legendaryPityEvery, colors.legendSegment) : '')
      + (meters.newHero !== null ? meter('New hero', meters.newHero, CONFIG.v14.recruit.newHeroGuaranteeEvery, colors.newSegment) : '');
    const eligible = CONFIG.heroes.filter(h => h.rarity === (selected === 'elite' ? 'legendary' : 'epic'));
    const featured = (eligible.find(h => !state.roster.some(owned => owned.id === h.id)) ?? eligible[0]!).id;
    const options = (['normal', 'elite'] as const).map(ticket => `<button class="ticket-choice" type="button" ${control('pool-' + ticket)} data-ticket="${ticket}" aria-pressed="${selected === ticket}">
      <b><i class="ticket-icon ${ticket === 'elite' ? 'elite-ticket' : ''}"></i>${title(ticket)}</b>
      ${raritySchema.options.map(rarity => `<span>${pct(ticketRates[ticket][rarity])}</span>`).join('')}</button>`).join('');
    const history = [...state.recentPulls].reverse().map(result => {
      const stone = result.duplicate && result.reward !== 'shards' && result.reward !== 'tome' && result.reward !== 'gold';
      const icon = stone ? heroStoneIcon(result.heroId, asset('ui/icon-stone.png'), this.heroAvatar(result.heroId, 16)) : '';
      const badge = result.duplicate ? `<span class="px-badge">${esc(pullRewardText(result.reward, result.rarity, result.heroId))}</span>` : '<span class="px-badge px-green">NEW</span>';
      return `<li data-rarity="${esc(result.rarity)}">${shape(result.rarity)}${icon}${esc(shortName(result.heroId))} ${badge}${result.pity ? ' <span class="px-badge px-gold">PITY</span>' : ''}</li>`;
    }).join('') || '<li class="px-muted">No pulls yet.</li>';
    const details = `Epic+ guaranteed within ${epicWindow} pulls in each pool. Normal stops at Epic. Copies grant that hero's Stone. At E6, extra copies become that rarity's shards.`;
    const actions = this.bulkRevision !== null ? `<strong>Spend ${cost * 10} ${title(selected)} tickets?</strong>${button('bulk-cancel', 'Cancel', 'data-action="bulk-cancel"')}${button('bulk-confirm', 'Confirm x10', 'data-action="bulk-confirm"', { primary: true, disabled: balance < cost * 10 })}`
      : `${button('pull-one', `Recruit x1 · ${cost} ${title(selected)}`, 'data-action="pull-one"', { disabled: balance < cost, primary: true })}${button('pull-ten', `Recruit x10 · ${cost * 10} ${title(selected)}`, 'data-action="pull-ten"', { disabled: balance < cost * 10, primary: true })}`;
    return [`<h2>Recruit</h2><div class="summon-desk"><section class="px-banner"><h3>Summoning Hall</h3><span class="px-pview" ${heroFrameStyle(heroConfig(featured).rarity)}>${this.portrait(featured, this.portraitScale(featured, 160, 112))}</span>
      <p class="summon-cost"><b>${shortName(featured)}</b>${rarityText(heroConfig(featured).rarity, title(heroConfig(featured).rarity))}</p></section>
      <section class="gear-panel pool-options"><header><h3>Choose a ticket</h3>${button('recruit-help', 'Odds & copies', `data-help-toggle data-help="${esc(details)}"`)}</header><div class="ticket-labels"><span>Base odds</span>${raritySchema.options.map(r => rarityText(r, title(r))).join('')}</div>${options}
      <p>${state.recruit.beginnerRemaining ? `First Legendary within ${state.recruit.beginnerRemaining} more Elite pulls.` : 'First Elite Legendary received.'}</p></section></div>
      <section class="px-recruit-pity" aria-label="Pity meters"><h3>${title(selected)} guarantees</h3>${pity}</section>
      <section class="px-history"><div class="px-heading px-heading-left"><h3>History</h3><span>${state.stats.pulls} pull${state.stats.pulls === 1 ? '' : 's'}</span></div><ol class="px-list" data-scroll="history">${history}</ol></section>`,
      `${button('altar-open', 'Shard Altar', 'data-altar-control="release"')}<div class="px-row">${actions}</div>`];
  }
  /** Upgrades (§7.4): 48 px rows of equipped gear with party badges, success rate, formatted cost, and inline enhance. */
  private upgrades(state: ManagementSnapshot): [string, string] {
    const entries = sortUpgradeItems(state.inventory, state.roster, state.partyIds, state.gold, this.upgradesSort);
    if (!entries.some(entry => entry.gear.id === this.selectedGear) && entries[0]) this.selectedGear = entries[0].gear.id;
    const selected = entries.find(entry => entry.gear.id === this.selectedGear)?.gear;
    const sortOptions: readonly Choice[] = [
      { value: 'partyCost', label: 'Party → Cost' },
      { value: 'lowestLevel', label: 'Lowest Lv' },
      { value: 'highestRarity', label: 'Highest Rarity' },
    ];
    const rows = entries.map(({ gear, owner, partySlot, cost, maxed, affordable }) => {
      const rate = maxed ? 0 : enhanceRate(gear.level + 1);
      const rateTone = rate >= 0.75 ? 'high' : rate >= 0.6 ? 'mid' : 'low';
      const partyBadge = partySlot !== null
        ? `<span class="px-urow-party" data-party="true">F${partySlot + 1}</span>`
        : '<span class="px-urow-party" data-party="false">Bench</span>';
      const rateBadge = maxed
        ? '<span class="px-urow-rate" data-rate="max">MAX</span>'
        : `<span class="px-urow-rate" data-rate="${rateTone}">${Math.round(rate * 100)}%</span>`;
      const costHtml = maxed
        ? '<span class="px-muted">MAX</span>'
        : `<span class="${affordable ? 'px-gold' : 'px-red'}">${fmt(cost)} G</span>`;
      return `<button type="button" class="px-urow${this.selectedGear === gear.id ? ' px-sel' : ''}" data-rarity="${gear.rarity}" ${control(`gear-${gear.id}`)} data-gear="${gear.id}" aria-pressed="${this.selectedGear === gear.id}">`
        + `${roleBadge(getPartyHeroDefinition(owner.id).role)}${icon(SLOT_ICON[gear.slot] ?? 'chest')}${shape(gear.rarity)}<span class="px-urow-text"><span class="px-urow-top">${rarityText(gear.rarity, `${gear.rarity.toUpperCase()} ${gear.slot}`)}<span class="px-urow-badges">${partyBadge}${rateBadge}</span></span><span class="px-urow-sub">Lv ${gear.level} · ${esc(shortName(owner.id))} · ${costHtml}</span></span></button>`;
    }).join('');
    return [`<header class="upgrades-header"><h2>Upgrades</h2><span class="upgrades-sort-group"><small class="px-muted">Sort</small>${this.dropdown('upgrades-sort', 'Sort upgrades', sortOptions, this.upgradesSort, 152, 'data-filter="upgrades-sort"')}</span></header><section class="gear-collection"><div class="gear-scroller px-urows" data-scroll="upgrades">${rows || '<p class="px-muted">No equipped items.</p>'}</div>${this.gearInspector(state, selected, false)}</section>`,
      `${button('back-gear', 'Back to Heroes', 'data-gear-page="loadouts"')}`];
  }
  /** Settings (§7.5): pause and mute toggles, four volume sliders (master + buses), zoom pair, placement dropdown, notes. */
  private settings(state: ManagementSnapshot): [string, string] {
    const prefs = this.compactPrefs, width = this.root.dataset.preset === '960' ? 280 : 400, zoom = String(prefs?.zoom ?? 1);
    const nextChest = Math.max(0, Math.ceil(state.offline.secondsUntilNextChest)), chestTime = nextChest >= 3600
      ? `${Math.floor(nextChest / 3600)}h ${Math.ceil(nextChest % 3600 / 60)}m` : `${Math.ceil(nextChest / 60)}m`;
    return [`<h2>Settings</h2><div class="px-settings px-v2-settings">
      <section class="px-offline-summary px-setting-group" aria-label="Offline progress"><div class="px-offline-rate"><h3>Offline progress</h3><span class="px-badge ${state.offline.earned ? 'px-green' : ''}">${state.offline.earned ? 'Earned' : 'Estimate'}</span></div><p>Farm ${esc(state.offline.stageId)} · ~${fmt(state.offline.goldPerHour)} gold/h · ~${fmt(state.offline.xpPerHour)} XP/h per hero</p><p>Cap ${state.offline.capHours} hours · next chest in ${chestTime}. Partial gold, XP, tickets, and chest progress carry across visits.</p></section>
      <section class="px-setting-group" aria-label="Simulation and audio"><h3>Simulation and audio</h3><div class="px-srow">${toggle('pause', 'pause', !state.paused, state.paused ? 'Resume simulation' : 'Pause simulation', 'Simulation running')}</div><div class="px-srow">${toggle('mute', 'mute', this.audioValue.muted, this.audioValue.muted ? 'Unmute audio' : 'Mute audio', 'Audio muted')}</div><div class="px-srow">${toggle('reduced-motion', 'reduced-motion', this.reducedMotionValue, this.reducedMotionValue ? 'Reduced motion on' : 'Reduced motion off', 'Reduce visual motion')}</div>${slider('master', 'Volume', this.audioValue.volume, width)}${slider('music', 'Music', this.sliderValue('music'), width)}${slider('sfx', 'SFX', this.sliderValue('sfx'), width)}${slider('ui', 'UI', this.sliderValue('ui'), width)}</section>
      <section class="px-setting-group" aria-label="Window"><h3>Window</h3><div class="px-srow px-zoomrow"><span class="px-slider-label">Zoom</span><span class="px-pair" role="group" aria-label="Zoom">${['1', '2'].map(value => button(`zoom-${value}`, `${value}×`, `data-zoom="${value}"`, { selected: zoom === value, className: 'px-zoom' })).join('')}</span></div><div class="px-srow">${this.dropdown('placement', 'Placement', [{ value: 'free', label: 'Free' }, { value: 'snapped', label: 'Snap to bottom' }], prefs?.placement ?? 'free', 160, 'data-setting="placement"')}${button('reset-size', 'Reset size', 'data-action="reset-size"')}</div><p>Integer zoom. Letterbox instead of fractional scaling.</p></section>
      <section class="px-setting-group" aria-label="Recovery"><h3>Save recovery</h3><p>If a save cannot be loaded, use the game window recovery panel to export it or discard it.</p>${button('recovery-help', 'Recovery help', 'data-help-toggle data-help="If a save cannot be loaded, use the game window recovery panel to export it or discard it."', { aria: 'Explain save recovery' })}</section></div>`, ''];
  }
}
