import type { AudioAdapter } from './audio';
import type { SalvageRules, V14Rule } from './config';
import type { GameEvent, GameState } from './core/model';
import type { HitRegion, Renderer } from './renderer';
import type { PanelTab, PixelUI } from './pixel-ui';
export interface GameDebug {
  getState(): GameState;
  step(n?: number): GameState;
  pause(): void;
  resume(): void;
  isPaused(): boolean;
  input(action: unknown): GameState;
  setSeed(seed: number): GameState;
  debugRunes(seed?: number): GameState;
  snapshot(): string;
  load(snapshot: unknown): GameState;
  getEvents(): GameEvent[];
  getHitRegions(): HitRegion[];
  /** Compact preview: the gacha reveal playing inside the PARTY CAMP Recruit tab, or null. */
  getManagementReveal?(): ReturnType<PixelUI['revealState']>;
  getLayout(): ReturnType<Renderer['getLayout']>;
  setShowcaseZoom(zoom: 1 | 2): void;
  getCombatProjection(state?: GameState): ReturnType<Renderer['getCombatProjection']>;
  openPanel(tab: PanelTab | null): void;
  whenReady(): Promise<void>;
  getAssetErrors(): string[];
  /** v1.4 rules (not saved; default none = 1.3.0). */
  setV14Rules(rules: readonly V14Rule[]): V14Rule[];
  getV14Rules(): V14Rule[];
  setSalvageRules(rules: SalvageRules | 'design' | 'default'): SalvageRules;
  getSalvageRules(): SalvageRules;
  /** Pins the reveal / welcome presentation clock to an absolute ms value; null = live performance.now(). */
  freezeClock(ms: number | null): void;
  debugShowcase(kind: 'skill' | 'drop', slot?: 'weapon' | 'armor' | 'charm'): void;
  debugShowcaseSeek(ms: number): void;
  getAudio(): ReturnType<AudioAdapter['debug']>;
  /** Applies an offline absence to the running state (like a restore) and shows the welcome-back panel. */
  away(ms: number): Record<string, unknown>;
  /** Dev hook: force the sync indicator. `null` clears the override. Works with no server configured. */
  debugSync?(phase: 'unconfigured' | 'synced' | 'syncing' | 'pending' | 'offline' | 'conflict' | null): void;
  /** Dev hook: open the progress-conflict prompt with sample device and cloud cards. */
  debugConflict?(): void;
  /** Dev hook: open Settings and fill the email form so a screenshot can show it. */
  debugFillLogin?(draft: { email: string; password: string; mode?: 'sign-in' | 'sign-up' }): void;
}
declare global { interface Window { __game: GameDebug } }
