import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../src/config';
import { blankEquipment, upgradeCost } from '../src/core/economy';
import { createState } from '../src/core/game';
import { xpToNext } from '../src/core/hero-progression';
import { emptyRunes, gearTemplateId, itemId, type Gear, type OwnedHero, type Rune } from '../src/core/model';
import { runeId } from '../src/core/runes';
import { ManagementAuthority } from '../src/management/authority';
import * as readinessMod from '../src/management/hero-readiness';
import {
  computeRosterReadiness,
  cycleHeroId,
  formatReadinessSummary,
  heroesNavPip,
} from '../src/management/hero-readiness';
import { ManagementView, type ManagementClient } from '../src/management/view';

vi.mock('../src/font', () => ({ loadFonts: () => Promise.resolve() }));
vi.mock('../src/atlas', () => ({
  AtlasLibrary: class {
    ready = Promise.resolve();
    portrait() { return null; }
    heroFace() { return null; }
    idleFrameIndex() { return 0; }
    portraitFrame() { return null; }
  },
}));

function makeGear(state: ReturnType<typeof createState>, slot: Gear['slot'], stats: Partial<Gear['stats']>, rarity: Gear['rarity'] = 'common', level = 0): Gear {
  return {
    id: itemId(state.seed, state.nextGearId++),
    templateId: gearTemplateId(slot, rarity),
    tradeable: false,
    slot,
    rarity,
    level,
    dropStage: 1,
    stats: { hp: 0, atk: 0, def: 0, hpPct: 0, atkPct: 0, speedPct: 0, critChance: 0, critDamage: 0, ...stats },
    acquiredAt: { tick: 0, source: 'drop' },
    spent: 0,
  };
}

function makeRune(
  state: ReturnType<typeof createState>,
  slot: Rune['slot'],
  set: Rune['set'],
  stat: Rune['main']['stat'],
  value: number,
  rarity: Rune['rarity'] = 'rare',
): Rune {
  return {
    id: runeId(state.seed, state.nextRuneId++),
    set,
    slot,
    rarity,
    level: 0,
    main: { stat, value },
    subs: [],
    locked: false,
    dropStage: 10,
    spent: 0,
  };
}

function cleanState(seed = 1) {
  const state = createState(seed, { starterGear: false });
  state.gold = 0;
  state.materials.rations = { basic: 0, fine: 0, rich: 0 };
  state.materials.tomes = 0;
  state.highestCleared = 0;
  state.runes = [];
  state.pendingChoice = [];
  for (const hero of state.roster) {
    hero.stones = 0;
    hero.evolve = 0;
    hero.skillRank = 0;
    hero.level = 1;
    hero.xp = 0;
    hero.equipment = blankEquipment();
    hero.runes = emptyRunes();
  }
  return state;
}

function addBenchHero(state: ReturnType<typeof createState>, id = 'fw'): OwnedHero {
  let hero = state.roster.find(entry => entry.id === id);
  if (!hero) {
    hero = { id, level: 1, xp: 0, evolve: 0, stones: 0, skillRank: 0, equipment: blankEquipment(), runes: emptyRunes() };
    state.roster.push(hero);
  }
  return hero;
}

// ── Minimal DOM harness for real ManagementView tests under vitest node ────────────────────────────────────────────────

type Listener = (event: unknown) => void;

function decodeHtml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function kebabToCamel(name: string): string {
  return name.replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

function camelToKebab(name: string): string {
  return name.replace(/[A-Z]/g, ch => `-${ch.toLowerCase()}`);
}

const VOID_TAGS = new Set(['img', 'input', 'br', 'hr', 'meta', 'link']);

class FakeElement {
  readonly tagName: string;
  parentElement: FakeElement | null = null;
  children: FakeElement[] = [];
  private ownText = '';
  hidden = false;
  scrollTop = 0;
  scrollLeft = 0;
  scrollWidth = 100;
  clientWidth = 100;
  offsetWidth = 100;
  offsetHeight = 30;
  value = '0';
  max = '100';
  min = '0';
  isContentEditable = false;
  private attrs = new Map<string, string>();
  private listeners = new Map<string, Listener[]>();
  private rawHtml = '';
  readonly style = {
    props: new Map<string, string>(),
    setProperty: (key: string, value: string) => { this.style.props.set(key, value); },
    left: '',
    top: '',
  };
  readonly classList = {
    add: (...names: string[]) => {
      const current = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) current.add(name);
      this.setAttribute('class', [...current].join(' '));
    },
    remove: (...names: string[]) => {
      const current = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) current.delete(name);
      this.setAttribute('class', [...current].join(' '));
    },
    contains: (name: string) => this.className.split(/\s+/).includes(name),
  };
  readonly dataset: Record<string, string | undefined>;

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
    this.dataset = new Proxy({} as Record<string, string | undefined>, {
      get: (_, prop) => {
        if (typeof prop !== 'string') return undefined;
        return this.attrs.get(`data-${camelToKebab(prop)}`);
      },
      set: (_, prop, value) => {
        if (typeof prop === 'string') this.attrs.set(`data-${camelToKebab(prop)}`, String(value));
        return true;
      },
      has: (_, prop) => typeof prop === 'string' && this.attrs.has(`data-${camelToKebab(prop)}`),
      deleteProperty: (_, prop) => {
        if (typeof prop === 'string') this.attrs.delete(`data-${camelToKebab(prop)}`);
        return true;
      },
      ownKeys: () => [...this.attrs.keys()].filter(k => k.startsWith('data-')).map(k => kebabToCamel(k.slice(5))),
    });
  }

  get textContent(): string {
    return this.ownText + this.children.map(child => child.textContent).join('');
  }
  set textContent(value: string) {
    this.ownText = value;
    if (this.children.length) this.children = [];
  }
  get className(): string { return this.attrs.get('class') ?? ''; }
  set className(value: string) { this.attrs.set('class', value); }
  get disabled(): boolean { return this.attrs.has('disabled'); }
  set disabled(value: boolean) { if (value) this.attrs.set('disabled', ''); else this.attrs.delete('disabled'); }
  get title(): string { return this.attrs.get('title') ?? ''; }
  set title(value: string) { this.attrs.set('title', value); }
  get id(): string { return this.attrs.get('id') ?? ''; }
  set id(value: string) { this.attrs.set('id', value); }
  get role(): string { return this.attrs.get('role') ?? ''; }
  set role(value: string) { this.attrs.set('role', value); }
  remove(): void {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }
  get firstChild(): FakeElement | null { return this.children[0] ?? null; }
  get isConnected(): boolean {
    if (this.dataset.rootMarker === 'true') return true;
    for (let cur = this.parentElement; cur; cur = cur.parentElement) {
      if (cur.dataset.rootMarker === 'true') return true;
    }
    return false;
  }

  setAttribute(name: string, value: string): void { this.attrs.set(name.toLowerCase(), value); }
  getAttribute(name: string): string | null { return this.attrs.get(name.toLowerCase()) ?? null; }
  hasAttribute(name: string): boolean { return this.attrs.has(name.toLowerCase()); }
  removeAttribute(name: string): void { this.attrs.delete(name.toLowerCase()); }
  toggleAttribute(name: string, force?: boolean): boolean {
    const next = force ?? !this.hasAttribute(name);
    if (next) this.setAttribute(name, ''); else this.removeAttribute(name);
    if (name === 'hidden') this.hidden = next;
    return next;
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) { node.parentElement = this; this.children.push(node); }
  }
  appendText(text: string): void { this.ownText += text; }
  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [];
    this.textContent = '';
    this.rawHtml = '';
    this.append(...nodes);
  }
  focus(): void {
    (globalThis.document as unknown as { activeElement: FakeElement | null }).activeElement = this;
  }
  scrollIntoView(): void { /* noop */ }
  getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 30, width: 100, height: 30 }; }
  hasPointerCapture(): boolean { return false; }
  releasePointerCapture(): void { /* noop */ }
  setPointerCapture(): void { /* noop */ }

  get innerHTML(): string { return this.rawHtml; }
  set innerHTML(html: string) {
    this.rawHtml = html;
    this.children = [];
    this.ownText = '';
    const parsed = parseHtmlFragment(html);
    for (const child of parsed) { child.parentElement = this; this.children.push(child); }
  }

  addEventListener(type: string, listener: Listener, options?: { signal?: AbortSignal }): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
    options?.signal?.addEventListener('abort', () => {
      const current = this.listeners.get(type);
      if (!current) return;
      const idx = current.indexOf(listener);
      if (idx >= 0) current.splice(idx, 1);
    });
  }

  dispatchEvent(event: { type: string; target?: unknown; preventDefault?: () => void; stopPropagation?: () => void; [key: string]: unknown }): void {
    const payload = {
      preventDefault: () => {},
      stopPropagation: () => {},
      ...event,
      target: event.target ?? this,
    };
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) listener(payload);
    for (let current = this.parentElement; current; current = current.parentElement) {
      for (const listener of [...(current.listeners.get(event.type) ?? [])]) listener(payload);
    }
  }

  contains(node: unknown): boolean {
    if (!(node instanceof FakeElement)) return false;
    let cur: FakeElement | null = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  matches(selector: string): boolean {
    return selector.split(',').some(part => matchesChain(this, part.trim()));
  }

  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this;
    for (let cur = this.parentElement; cur; cur = cur.parentElement) {
      if (cur.matches(selector)) return cur;
    }
    return null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function matchesSimple(el: FakeElement, simple: string): boolean {
  let rest = simple.trim();
  if (!rest) return false;
  const tagMatch = /^[a-z0-9-]+/i.exec(rest);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('.')) {
      const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || !el.classList.contains(m[1]!)) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('#')) {
      const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const m = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)"|='([^']*)'|=([^\]]*))?\]/.exec(rest);
      if (!m) return false;
      const attrName = m[1]!.toLowerCase();
      const expected = m[2] ?? m[3] ?? m[4];
      if (!el.hasAttribute(attrName)) return false;
      if (expected !== undefined && el.getAttribute(attrName) !== expected) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(':not(')) {
      const end = rest.indexOf(')');
      if (end < 0) return false;
      const inner = rest.slice(5, end);
      if (matchesSimple(el, inner)) return false;
      rest = rest.slice(end + 1);
    } else {
      return false;
    }
  }
  return true;
}

function matchesChain(el: FakeElement, selector: string): boolean {
  const tokens = selector.split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  if (!matchesSimple(el, tokens[tokens.length - 1]!)) return false;
  let current = el.parentElement;
  for (let i = tokens.length - 2; i >= 0; i -= 1) {
    const token = tokens[i]!;
    if (token === '>') {
      const parentToken = tokens[i - 1]!;
      if (!current || !matchesSimple(current, parentToken)) return false;
      current = current.parentElement;
      i -= 1;
      continue;
    }
    while (current && !matchesSimple(current, token)) current = current.parentElement;
    if (!current) return false;
    current = current.parentElement;
  }
  return true;
}

function parseHtmlFragment(html: string): FakeElement[] {
  const root = new FakeElement('fragment');
  const stack: FakeElement[] = [root];
  const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(html)) !== null) {
    const [, closing, tag, attrStr, text] = match;
    const parent = stack[stack.length - 1]!;
    if (text !== undefined) {
      parent.appendText(decodeHtml(text));
      continue;
    }
    if (closing) {
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i]!.tagName === tag!.toUpperCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const el = new FakeElement(tag!);
    const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(attrStr ?? '')) !== null) {
      const name = a[1]!.toLowerCase();
      const val = a[2] ?? a[3] ?? a[4] ?? '';
      el.setAttribute(name, decodeHtml(val));
      if (name === 'hidden') el.hidden = true;
    }
    el.parentElement = parent;
    parent.children.push(el);
    if (!VOID_TAGS.has(tag!.toLowerCase()) && !(attrStr ?? '').trim().endsWith('/')) {
      stack.push(el);
    }
  }
  return root.children;
}

function setupFakeDom() {
  const docListeners = new Map<string, Listener[]>();
  const winListeners = new Map<string, Listener[]>();
  const addTo = (map: Map<string, Listener[]>) => (type: string, fn: Listener, options?: { signal?: AbortSignal }) => {
    const list = map.get(type) ?? [];
    list.push(fn);
    map.set(type, list);
    options?.signal?.addEventListener('abort', () => {
      const cur = map.get(type);
      if (!cur) return;
      const idx = cur.indexOf(fn);
      if (idx >= 0) cur.splice(idx, 1);
    });
  };
  const fakeWindow = {
    location: { href: 'http://127.0.0.1:5173/' },
    setInterval: vi.fn(() => 1),
    clearInterval: vi.fn(),
    setTimeout: vi.fn(() => 1),
    clearTimeout: vi.fn(),
    requestAnimationFrame: vi.fn(() => 1),
    cancelAnimationFrame: vi.fn(),
    addEventListener: addTo(winListeners),
  };
  const fakeDocument = {
    hidden: false,
    activeElement: null as FakeElement | null,
    body: new FakeElement('body'),
    addEventListener: addTo(docListeners),
    createElement: (tag: string) => new FakeElement(tag),
  };
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('HTMLButtonElement', FakeElement);
  vi.stubGlobal('HTMLInputElement', FakeElement);
  vi.stubGlobal('Node', FakeElement);
  vi.stubGlobal('PointerEvent', class {});
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }));
  const root = new FakeElement('section');
  root.dataset.rootMarker = 'true';
  root.dataset.preset = '1280';
  return { root, fakeWindow, fakeDocument };
}

function createClient(authority: ManagementAuthority): ManagementClient {
  return {
    snapshot: async () => authority.snapshot(),
    execute: async (action, revision, requestId) => authority.execute({ clientId: 'test', requestId, expectedRevision: revision, action }),
    compare: async (heroId, gearId) => authority.compareGear(heroId, gearId),
    pause: async paused => { authority.setPaused(paused); },
    getAudio: async () => ({ muted: false, volume: 0.5 }),
    setAudio: async () => {},
    getCompactPrefs: async () => ({ version: 1, placement: 'free', zoom: 1, sourceWidth: 640, sourceHeight: 160, anchorX: 0, anchorY: 0 }),
    setCompactPrefs: async () => {},
    getReducedMotion: async () => false,
    setReducedMotion: async () => {},
    close: () => {},
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ── 1. Individual readiness triggers ───────────────────────────────────────────────────────────────────────────────────

describe('computeRosterReadiness triggers', () => {
  it('detects canEvolve when stones and gold suffice, and clears when insufficient or capped at E6', () => {
    const state = cleanState(1);
    const hero = state.roster.find(h => h.id === state.partyIds[0])!;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canEvolve).toBe(false);

    hero.stones = 1;
    state.gold = CONFIG.heroProgression.evolveGold[0]! - 1;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canEvolve).toBe(false);

    state.gold = CONFIG.heroProgression.evolveGold[0]!;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canEvolve).toBe(true);

    hero.evolve = 6;
    state.gold = 10_000_000;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canEvolve).toBe(false);
  });

  it('detects canLevelUp when rations cross the next level threshold, and clears when short or at level cap', () => {
    const state = cleanState(2);
    const hero = state.roster.find(h => h.id === state.partyIds[0])!;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canLevelUp).toBe(false);

    // At level 30, 1 Basic Ration (+4,000 XP) is not enough to reach the next level.
    hero.level = 30;
    hero.xp = 0;
    expect(xpToNext(30)).toBeGreaterThan(CONFIG.heroProgression.rations.basic);
    state.materials.rations.basic = 1;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canLevelUp).toBe(false);

    // Providing enough rations to cross next level flips canLevelUp on.
    state.materials.rations.rich = 5;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canLevelUp).toBe(true);

    // At level cap, canLevelUp is always false.
    hero.level = CONFIG.growth.levelCap;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canLevelUp).toBe(false);
  });

  it('detects canRankSkill when tomes and gold suffice, and clears when short or at max rank', () => {
    const state = cleanState(3);
    const hero = state.roster.find(h => h.id === state.partyIds[0])!;
    const rank1Gold = CONFIG.skillTomes.ranks[0]!.gold;

    state.materials.tomes = 1;
    state.gold = rank1Gold - 1;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canRankSkill).toBe(false);

    state.gold = rank1Gold;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canRankSkill).toBe(true);

    state.materials.tomes = 0;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canRankSkill).toBe(false);

    state.materials.tomes = 10;
    state.gold = 10_000_000;
    hero.skillRank = CONFIG.skillTomes.ranks.length;
    expect(computeRosterReadiness(state).byHero[hero.id]!.canRankSkill).toBe(false);
  });

  it('detects hasBetterGear only for unequipped bag items that strictly increase displayPower', () => {
    const state = cleanState(4);
    const hero = state.roster.find(h => h.id === state.partyIds[0])!;
    const teammate = state.roster.find(h => h.id === state.partyIds[1])!;

    const wornWeapon = makeGear(state, 'weapon', { atk: 20 });
    const strongerOnTeammate = makeGear(state, 'weapon', { atk: 120 }, 'epic');
    const weakerFree = makeGear(state, 'weapon', { atk: 10 });
    const equalFree = makeGear(state, 'weapon', { atk: 20 });
    state.inventory.push(wornWeapon, strongerOnTeammate, weakerFree, equalFree);
    hero.equipment.weapon = wornWeapon.id;
    teammate.equipment.weapon = strongerOnTeammate.id;

    // Neither teammate's equipped weapon nor weaker/equal free weapons trigger hasBetterGear.
    expect(computeRosterReadiness(state).byHero[hero.id]!.hasBetterGear).toBe(false);

    // An unequipped strictly stronger weapon flips hasBetterGear on.
    const upgradeFree = makeGear(state, 'weapon', { atk: 45 }, 'rare');
    state.inventory.push(upgradeFree);
    expect(computeRosterReadiness(state).byHero[hero.id]!.hasBetterGear).toBe(true);
  });

  it('detects hasRuneUpgrade only when runes are unlocked and unequipped runes fill an empty slot or raise Power', () => {
    const state = cleanState(5);
    const hero = state.roster.find(h => h.id === state.partyIds[0])!;
    const teammate = state.roster.find(h => h.id === state.partyIds[1])!;

    const freeSlot1 = makeRune(state, 1, 'might', 'atk', 25);
    state.runes.push(freeSlot1);

    // Locked before CONFIG.runes.unlockStage.
    state.highestCleared = CONFIG.runes.unlockStage - 1;
    expect(computeRosterReadiness(state).byHero[hero.id]!.hasRuneUpgrade).toBe(false);

    // Unlocked: empty slot 1 + free slot 1 rune => true.
    state.highestCleared = CONFIG.runes.unlockStage;
    expect(computeRosterReadiness(state).byHero[hero.id]!.hasRuneUpgrade).toBe(true);

    // If that rune is worn by another hero, no free rune remains => false.
    teammate.runes = [freeSlot1.id, null, null, null, null, null];
    expect(computeRosterReadiness(state).byHero[hero.id]!.hasRuneUpgrade).toBe(false);

    // If hero wears a strong slot 1 rune and only a weaker free slot 1 rune exists => false.
    const strongSlot1 = makeRune(state, 1, 'might', 'atk', 90, 'legendary');
    const weakFreeSlot1 = makeRune(state, 1, 'might', 'atk', 5, 'common');
    state.runes.push(strongSlot1, weakFreeSlot1);
    hero.runes = [strongSlot1.id, null, null, null, null, null];
    expect(computeRosterReadiness(state).byHero[hero.id]!.hasRuneUpgrade).toBe(false);

    // Adding a strictly stronger free slot 1 rune flips hasRuneUpgrade back to true.
    const betterFreeSlot1 = makeRune(state, 1, 'might', 'atk', 140, 'legendary');
    state.runes.push(betterFreeSlot1);
    expect(computeRosterReadiness(state).byHero[hero.id]!.hasRuneUpgrade).toBe(true);
  });
});

// ── 2. Anti-noise bench scoping ────────────────────────────────────────────────────────────────────────────────────────

describe('anti-noise bench scoping', () => {
  it('keeps bench cardReady false unless canEvolve, while preserving all 5 tabReady flags for inspection', () => {
    const state = cleanState(6);
    const partyHero = state.roster.find(h => h.id === state.partyIds[0])!;
    const benchHero = addBenchHero(state, 'fw');

    state.highestCleared = CONFIG.runes.unlockStage;
    state.gold = 500_000;
    state.materials.rations.basic = 5;
    state.materials.tomes = 2;
    state.inventory.push(makeGear(state, 'weapon', { atk: 30 }));
    state.runes.push(makeRune(state, 1, 'might', 'atk', 20));

    const result = computeRosterReadiness(state);
    const partyReady = result.byHero[partyHero.id]!;
    const benchReady = result.byHero[benchHero.id]!;

    expect(partyReady.inParty).toBe(true);
    expect(partyReady.cardReady).toBe(true);
    expect(partyReady.tabReady).toEqual({ items: true, runes: true, skills: true, levelUp: true, evolve: false, stats: false });
    expect(partyReady.cardSummary).toBe('Ready: Skill R1 · Level Up · Better Gear · Runes');

    expect(benchReady.inParty).toBe(false);
    expect(benchReady.tabReady).toEqual({ items: true, runes: true, skills: true, levelUp: true, evolve: false, stats: false });
    expect(benchReady.cardReady).toBe(false);
    expect(benchReady.cardSummary).toBe('');
    expect(benchReady.summary).toBe('Ready: Skill R1 · Level Up · Better Gear · Runes');

    // Granting a Stone for the bench hero lights up bench cardReady and scopes cardSummary to Evolve only.
    benchHero.stones = 1;
    const withStone = computeRosterReadiness(state).byHero[benchHero.id]!;
    expect(withStone.canEvolve).toBe(true);
    expect(withStone.cardReady).toBe(true);
    expect(withStone.cardSummary).toBe('Ready: Evolve E1');
    expect(withStone.summary).toBe('Ready: Evolve E1 · Skill R1 · Level Up · Better Gear · Runes');
  });

  it('sets party cardReady true for each individual readiness trigger', () => {
    const scenarios: Array<(state: ReturnType<typeof createState>, hero: OwnedHero) => void> = [
      (s, h) => { h.stones = 1; s.gold = CONFIG.heroProgression.evolveGold[0]!; },
      s => { s.materials.rations.basic = 2; },
      s => { s.materials.tomes = 1; s.gold = CONFIG.skillTomes.ranks[0]!.gold; },
      s => { s.inventory.push(makeGear(s, 'weapon', { atk: 20 })); },
      s => { s.highestCleared = CONFIG.runes.unlockStage; s.runes.push(makeRune(s, 1, 'might', 'atk', 20)); },
    ];
    for (const apply of scenarios) {
      const state = cleanState(7);
      const partyHero = state.roster.find(h => h.id === state.partyIds[0])!;
      apply(state, partyHero);
      expect(computeRosterReadiness(state).byHero[partyHero.id]!.cardReady).toBe(true);
    }
  });
});

// ── 3. heroesNavPip precedence ─────────────────────────────────────────────────────────────────────────────────────────

describe('heroesNavPip precedence', () => {
  it('returns blue for pendingChoice even when evolves and gear enhancements are ready', () => {
    const state = cleanState(8);
    const hero = state.roster.find(h => h.id === state.partyIds[0])!;
    const itemA = makeGear(state, 'weapon', { atk: 10 });
    const itemB = makeGear(state, 'armor', { hp: 50 });
    state.inventory.push(itemA);
    hero.equipment.weapon = itemA.id;
    hero.stones = 1;
    state.gold = 500_000;
    state.pendingChoice = [[itemA, itemB]];

    expect(heroesNavPip(state)).toBe('blue');
    expect(computeRosterReadiness(state).navPip).toBe('blue');
  });

  it('returns gold for ready party hero, evolvable bench hero, or enhanceable equipped gear, and undefined otherwise', () => {
    const state = cleanState(9);
    const bench = addBenchHero(state, 'fw');
    expect(heroesNavPip(state)).toBeUndefined();

    // Bench hero with only free gear/rations/tomes should NOT trigger nav pip.
    const partyWithGear = cleanState(9);
    const benchOnly = addBenchHero(partyWithGear, 'fw');
    for (const id of partyWithGear.partyIds) {
      const h = partyWithGear.roster.find(entry => entry.id === id)!;
      h.level = CONFIG.growth.levelCap;
      h.skillRank = CONFIG.skillTomes.ranks.length;
      const big = makeGear(partyWithGear, 'weapon', { atk: 999 }, 'legendary', CONFIG.gear.upgrade.maxLevel);
      partyWithGear.inventory.push(big);
      h.equipment.weapon = big.id;
    }
    partyWithGear.materials.rations.basic = 5;
    partyWithGear.materials.tomes = 2;
    partyWithGear.inventory.push(makeGear(partyWithGear, 'weapon', { atk: 10 }));
    expect(computeRosterReadiness(partyWithGear).byHero[benchOnly.id]!.tabReady.levelUp).toBe(true);
    expect(heroesNavPip(partyWithGear)).toBeUndefined();

    // Bench hero with Stone + gold triggers gold nav pip.
    bench.stones = 1;
    state.gold = CONFIG.heroProgression.evolveGold[0]!;
    expect(heroesNavPip(state)).toBe('gold');

    // Equipped gear enhanceable with gold triggers gold nav pip even with no ready hero flags.
    const enhanceOnly = cleanState(10);
    const worn = makeGear(enhanceOnly, 'weapon', { atk: 10 }, 'common', 0);
    enhanceOnly.inventory.push(worn);
    enhanceOnly.roster.find(h => h.id === enhanceOnly.partyIds[0])!.equipment.weapon = worn.id;
    enhanceOnly.gold = upgradeCost(worn);
    expect(computeRosterReadiness(enhanceOnly).readyCount).toBe(0);
    expect(heroesNavPip(enhanceOnly)).toBe('gold');
  });
});

// ── 4. Summary formatting & cycling helpers ────────────────────────────────────────────────────────────────────────────

describe('summary formatting and hero cycling helper', () => {
  it('formats flags in priority order and returns empty string when nothing is ready', () => {
    expect(formatReadinessSummary({ evolve: 1, skillRank: 0 }, {
      canEvolve: true,
      canRankSkill: true,
      canLevelUp: true,
      hasBetterGear: true,
      hasRuneUpgrade: true,
    })).toBe('Ready: Evolve E2 · Skill R1 · Level Up · Better Gear · Runes');

    expect(formatReadinessSummary({ evolve: 0, skillRank: 2 }, {
      canEvolve: false,
      canRankSkill: true,
      canLevelUp: false,
      hasBetterGear: true,
      hasRuneUpgrade: false,
    })).toBe('Ready: Skill R3 · Better Gear');

    expect(formatReadinessSummary({ evolve: 0, skillRank: 0 }, {
      canEvolve: false,
      canRankSkill: false,
      canLevelUp: false,
      hasBetterGear: false,
      hasRuneUpgrade: false,
    })).toBe('');
  });

  it('cycles with wraparound, ignores single/empty lists, and steps a pinned hero into a non-empty list', () => {
    expect(cycleHeroId([], 'a', 1)).toBeUndefined();
    expect(cycleHeroId(['a'], 'a', 1)).toBeUndefined();
    expect(cycleHeroId(['a'], 'a', -1)).toBeUndefined();
    expect(cycleHeroId(['a', 'b', 'c'], 'a', 1)).toBe('b');
    expect(cycleHeroId(['a', 'b', 'c'], 'c', 1)).toBe('a');
    expect(cycleHeroId(['a', 'b', 'c'], 'a', -1)).toBe('c');
    // Pinned hero not in active list steps cleanly into the list.
    expect(cycleHeroId(['b'], 'pinned', 1)).toBe('b');
    expect(cycleHeroId(['b', 'c'], 'pinned', 1)).toBe('b');
    expect(cycleHeroId(['b', 'c'], 'pinned', -1)).toBe('c');
  });
});

// ── 5. ManagementView UI / DOM integration tests ───────────────────────────────────────────────────────────────────────

describe('ManagementView readiness pips, Ready filter, anti-jump pinning, cycling & caching', () => {
  it('renders Home party card pips, nav pip precedence, sub-tab pips, and bench-scoped roster card pips with ARIA labels', async () => {
    const { root } = setupFakeDom();
    const state = cleanState(11);
    const front = state.roster.find(h => h.id === state.partyIds[0])!;
    const middle = state.roster.find(h => h.id === state.partyIds[1])!;
    const rear = state.roster.find(h => h.id === state.partyIds[2])!;
    const benchQuiet = addBenchHero(state, 'fw');
    const benchEvolve = addBenchHero(state, 'ew2');

    // Make only front & benchEvolve ready (front via Evolve + Skill, middle/rear maxed on level/skill, benchQuiet only has rations/gear eligible via tab).
    state.gold = 500_000;
    state.highestCleared = CONFIG.runes.unlockStage;
    front.stones = 1;
    state.materials.tomes = 1;
    state.materials.rations.basic = 4;
    middle.level = CONFIG.growth.levelCap;
    middle.skillRank = CONFIG.skillTomes.ranks.length;
    rear.level = CONFIG.growth.levelCap;
    rear.skillRank = CONFIG.skillTomes.ranks.length;
    benchEvolve.stones = 1;

    const authority = new ManagementAuthority(state);
    const view = new ManagementView(root as unknown as HTMLElement, createClient(authority), () => {});
    await view.open('home');

    // Nav pip is gold; Home party card for front has pip & ARIA summary, middle/rear have none.
    const navHeroesPip = root.querySelector('nav [data-tab="heroes"] .px-pip');
    expect(navHeroesPip?.getAttribute('data-pip')).toBe('gold');
    expect(navHeroesPip?.getAttribute('aria-hidden')).toBe('true');

    // Pending chest choice gives blue nav pip precedence over gold upgrades.
    const chestA = makeGear(state, 'weapon', { atk: 15 });
    const chestB = makeGear(state, 'armor', { hp: 30 });
    authority.getState().pendingChoice = [[chestA, chestB]];
    await (view as unknown as { refresh: () => Promise<void> }).refresh();
    expect(root.querySelector('nav [data-tab="heroes"] .px-pip')?.getAttribute('data-pip')).toBe('blue');
    authority.getState().pendingChoice = [];
    await (view as unknown as { refresh: () => Promise<void> }).refresh();
    expect(root.querySelector('nav [data-tab="heroes"] .px-pip')?.getAttribute('data-pip')).toBe('gold');

    const frontHome = root.querySelector(`[data-open-hero="${front.id}"]`)!;
    expect(frontHome.querySelector('.px-pip[data-pip="gold"][aria-hidden="true"]')).not.toBeNull();
    expect(frontHome.getAttribute('aria-label')).toContain('Ready: Evolve E1 · Skill R1 · Level Up');
    expect(frontHome.getAttribute('title')).toBe('Ready: Evolve E1 · Skill R1 · Level Up');

    const middleHome = root.querySelector(`[data-open-hero="${middle.id}"]`)!;
    expect(middleHome.querySelector('.px-pip')).toBeNull();
    expect(middleHome.getAttribute('title')).toBeNull();

    // Switch to Heroes tab and verify sub-tab pips and bench-scoped roster card pips.
    await view.open('heroes');
    expect(root.querySelector('#hero-tab-evolve .px-pip[aria-hidden="true"]')).not.toBeNull();
    expect(root.querySelector('#hero-tab-skills .px-pip[aria-hidden="true"]')).not.toBeNull();
    expect(root.querySelector('#hero-tab-levelUp .px-pip[aria-hidden="true"]')).not.toBeNull();
    expect(root.querySelector('#hero-tab-stats .px-pip')).toBeNull();
    expect(root.querySelector('#hero-tab-evolve')?.getAttribute('aria-label')).toBe('Evolve — Ready: Evolve E1');

    // Party hero card & evolvable bench hero card have pips; quiet bench hero card has NO pip.
    expect(root.querySelector(`[data-hero="${front.id}"] .card-scene .px-pip`)).not.toBeNull();
    expect(root.querySelector(`[data-hero="${benchEvolve.id}"] .card-scene .px-pip`)).not.toBeNull();
    expect(root.querySelector(`[data-hero="${benchEvolve.id}"]`)?.getAttribute('title')).toBe('Ready: Evolve E1');
    expect(root.querySelector(`[data-hero="${benchQuiet.id}"] .card-scene .px-pip`)).toBeNull();

    // Selecting the quiet bench hero STILL shows its sub-tab pips (Level Up & Skills) in heroDossier.
    root.querySelector(`[data-hero="${benchQuiet.id}"]`)!.dispatchEvent({ type: 'click' });
    expect(root.querySelector('#hero-tab-levelUp .px-pip')).not.toBeNull();
    expect(root.querySelector('#hero-tab-skills .px-pip')).not.toBeNull();
    expect(root.querySelector('#hero-tab-evolve .px-pip')).toBeNull();

    view.dispose();
  });

  it('filters with Ready toggle, pins selected hero after completing last upgrade, and renders Show all heroes when empty', async () => {
    const { root } = setupFakeDom();
    const state = cleanState(12);
    const front = state.roster.find(h => h.id === state.partyIds[0])!;
    const middle = state.roster.find(h => h.id === state.partyIds[1])!;
    const rear = state.roster.find(h => h.id === state.partyIds[2])!;
    // Give ONLY front hero 1 Evolve ready (gold exact for 1 evolve, no rations/tomes/gear/runes).
    front.stones = 1;
    state.gold = CONFIG.heroProgression.evolveGold[0]!;
    expect(middle.stones).toBe(0);
    expect(rear.stones).toBe(0);

    const authority = new ManagementAuthority(state);
    const view = new ManagementView(root as unknown as HTMLElement, createClient(authority), () => {});
    await view.open('heroes');

    const readyBtn = root.querySelector('[data-hero-ready-filter]')!;
    expect(readyBtn.getAttribute('aria-pressed')).toBe('false');
    expect(readyBtn.textContent).toContain('Ready (1)');
    expect(root.querySelectorAll('.hero-card.locked-card').length).toBeGreaterThan(0);

    // Toggle Ready filter on: only front card remains, locked cards are hidden.
    readyBtn.dispatchEvent({ type: 'click' });
    expect(root.querySelector('[data-hero-ready-filter]')?.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelectorAll('.hero-card[data-hero]').map(el => el.dataset.hero)).toEqual([front.id]);
    expect(root.querySelectorAll('.hero-card.locked-card')).toHaveLength(0);
    // Cycle buttons disabled because only 1 hero is in filtered list.
    expect(root.querySelector('[data-control="hero-prev"]')?.disabled).toBe(true);
    expect(root.querySelector('[data-control="hero-next"]')?.disabled).toBe(true);

    // Open Evolve tab, review and confirm evolve -> finishes front's last upgrade!
    root.querySelector('#hero-tab-evolve')!.dispatchEvent({ type: 'click' });
    root.querySelector('[data-progression-control="review"]')!.dispatchEvent({ type: 'click' });
    root.querySelector('[data-progression-control="pay"]')!.dispatchEvent({ type: 'click' });
    await Promise.resolve();
    await Promise.resolve();

    // Anti-jump pinning: front stays displayed in heroDossier with powerDelta instead of jumping away to empty state!
    expect(root.querySelector('.hero-profile')).not.toBeNull();
    expect(root.querySelector('.hero-empty-state')).toBeNull();
    expect(root.querySelector('.hero-power-change')).not.toBeNull();
    expect(root.querySelector('[data-hero-ready-filter]')?.textContent).toContain('Ready (0)');

    // Toggling Ready off and back on with 0 ready heroes shows inline empty state + Show all heroes reset button.
    root.querySelector('[data-hero-ready-filter]')!.dispatchEvent({ type: 'click' });
    expect(root.querySelectorAll('.hero-card[data-hero]').length).toBe(state.roster.length);
    root.querySelector('[data-hero-ready-filter]')!.dispatchEvent({ type: 'click' });
    expect(root.querySelector('.hero-empty-state')?.textContent).toContain('No heroes have ready upgrades.');
    const resetBtn = root.querySelector('[data-action="clear-hero-filters"]')!;
    expect(resetBtn.textContent).toContain('Show all heroes');

    resetBtn.dispatchEvent({ type: 'click' });
    expect(root.querySelector('[data-hero-ready-filter]')?.getAttribute('aria-pressed')).toBe('false');
    expect(root.querySelectorAll('.hero-card[data-hero]').length).toBe(state.roster.length);

    view.dispose();
  });

  it('cycles heroes with prev/next buttons and [ / ] keys while respecting modal, drawer, dropdown, and input guards', async () => {
    const { root } = setupFakeDom();
    const state = cleanState(13);
    const [firstId, secondId, thirdId] = state.partyIds as [string, string, string];
    // Give first and third an evolve so Ready filter has 2 heroes, with gold for both evolves.
    state.roster.find(h => h.id === firstId)!.stones = 1;
    state.roster.find(h => h.id === thirdId)!.stones = 1;
    state.gold = CONFIG.heroProgression.evolveGold[0]! * 2;

    const authority = new ManagementAuthority(state);
    const view = new ManagementView(root as unknown as HTMLElement, createClient(authority), () => {});
    await view.open('heroes');

    // Toggle Ready filter so active filtered owned roster is [firstId, thirdId].
    root.querySelector('[data-hero-ready-filter]')!.dispatchEvent({ type: 'click' });
    expect(root.querySelectorAll('.hero-card[data-hero]').map(el => el.dataset.hero)).toEqual([firstId, thirdId]);
    expect(root.querySelector('.hero-card[aria-pressed="true"]')?.dataset.hero).toBe(firstId);

    // Click next button -> moves to thirdId (skipping unready secondId and locked heroes).
    root.querySelector('[data-control="hero-next"]')!.dispatchEvent({ type: 'click' });
    expect(root.querySelector('.hero-card[aria-pressed="true"]')?.dataset.hero).toBe(thirdId);

    // Press ']' -> wraps back to firstId.
    root.dispatchEvent({ type: 'keydown', key: ']', target: root });
    expect(root.querySelector('.hero-card[aria-pressed="true"]')?.dataset.hero).toBe(firstId);

    // Press '[' -> wraps to thirdId.
    root.dispatchEvent({ type: 'keydown', key: '[', target: root });
    expect(root.querySelector('.hero-card[aria-pressed="true"]')?.dataset.hero).toBe(thirdId);

    // Ignored when modifier key is pressed.
    root.dispatchEvent({ type: 'keydown', key: ']', ctrlKey: true, target: root });
    expect(root.querySelector('.hero-card[aria-pressed="true"]')?.dataset.hero).toBe(thirdId);

    // Ignored when focus is on <input class="roster-rail">.
    const rail = root.querySelector('.roster-rail')!;
    root.dispatchEvent({ type: 'keydown', key: ']', target: rail });
    expect(root.querySelector('.hero-card[aria-pressed="true"]')?.dataset.hero).toBe(thirdId);

    // Ignored when a dropdown is open.
    root.querySelector('[data-dd-toggle="hero-role"]')!.dispatchEvent({ type: 'click' });
    root.dispatchEvent({ type: 'keydown', key: ']', target: root });
    expect(root.querySelector('.hero-card[aria-pressed="true"]')?.dataset.hero).toBe(thirdId);
    root.dispatchEvent({ type: 'keydown', key: 'Escape', target: root });

    // Ignored when evolve confirmation dialog is open.
    root.querySelector('#hero-tab-evolve')!.dispatchEvent({ type: 'click' });
    root.querySelector('[data-progression-control="review"]')!.dispatchEvent({ type: 'click' });
    root.dispatchEvent({ type: 'keydown', key: ']', target: root });
    expect(root.querySelector('[role="dialog"]')).not.toBeNull();
    root.dispatchEvent({ type: 'keydown', key: 'Escape', target: root });

    // Ignored when equip drawer is open.
    root.querySelector('#hero-tab-items')!.dispatchEvent({ type: 'click' });
    root.querySelector('[data-loadout-slot="weapon"]')!.dispatchEvent({ type: 'click' });
    expect(root.querySelector('.gear-drawer')).not.toBeNull();
    root.dispatchEvent({ type: 'keydown', key: ']', target: root });
    expect(root.querySelector('.gear-drawer')).not.toBeNull();
    root.dispatchEvent({ type: 'keydown', key: 'Escape', target: root });

    // Ignored when rune drawer is open.
    authority.getState().highestCleared = CONFIG.runes.unlockStage;
    await (view as unknown as { refresh: () => Promise<void> }).refresh();
    root.querySelector('#hero-tab-runes')!.dispatchEvent({ type: 'click' });
    root.querySelector('[data-rune-slot="1"]')!.dispatchEvent({ type: 'click' });
    expect(root.querySelector('.rune-drawer')).not.toBeNull();
    root.dispatchEvent({ type: 'keydown', key: ']', target: root });
    expect(root.querySelector('.rune-drawer')).not.toBeNull();
    root.dispatchEvent({ type: 'keydown', key: 'Escape', target: root });

    // Complete thirdId's evolve while Ready filter is active: thirdId stays pinned, and ▶ can step into [firstId]!
    expect(secondId).toBeDefined();
    root.querySelector('#hero-tab-evolve')!.dispatchEvent({ type: 'click' });
    root.querySelector('[data-progression-control="review"]')!.dispatchEvent({ type: 'click' });
    root.querySelector('[data-progression-control="pay"]')!.dispatchEvent({ type: 'click' });
    await Promise.resolve();
    await Promise.resolve();
    expect(root.querySelector('[data-control="hero-next"]')?.disabled).toBe(false);
    root.querySelector('[data-control="hero-next"]')!.dispatchEvent({ type: 'click' });
    expect(root.querySelector('.hero-card[aria-pressed="true"]')?.dataset.hero).toBe(firstId);

    view.dispose();
  });

  it('reuses cached RosterReadiness across 200ms refresh polls when contentSignature is unchanged', async () => {
    const { root } = setupFakeDom();
    const state = cleanState(14);
    const authority = new ManagementAuthority(state);
    let tick = 0;
    const baseClient = createClient(authority);
    const pollingClient: ManagementClient = {
      ...baseClient,
      snapshot: async () => ({ ...authority.snapshot(), tick: ++tick }),
    };
    const spy = vi.spyOn(readinessMod, 'computeRosterReadiness');

    const view = new ManagementView(root as unknown as HTMLElement, pollingClient, () => {});
    await view.open('heroes');
    const callsAfterOpen = spy.mock.calls.length;
    expect(callsAfterOpen).toBe(1);

    // Trigger refresh polls where only tick increments (contentSignature unchanged).
    await (view as unknown as { refresh: () => Promise<void> }).refresh();
    await (view as unknown as { refresh: () => Promise<void> }).refresh();
    expect(spy.mock.calls.length).toBe(callsAfterOpen);

    // Mutate gold so contentSignature changes -> recomputes exactly once.
    authority.getState().gold = 9999;
    await (view as unknown as { refresh: () => Promise<void> }).refresh();
    expect(spy.mock.calls.length).toBe(callsAfterOpen + 1);

    view.dispose();
  });
});
