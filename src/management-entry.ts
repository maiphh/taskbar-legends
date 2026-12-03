import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ManagementView } from './management/view';
import type { ManagementClient } from './management/view';
import type { ManagementCommand, ManagementReply } from './management/authority';
import type { HeroGearComparison } from './management/authority';
import type { CompactPrefs } from './platform/desktop/compact-geometry';
import { NativeRpc } from './management/native-rpc';
import { presentationReducedMotionPreference, setPresentationReducedMotionPreference } from './pixel-ui';
import type { OnlineAccountAction } from './online/actions';
import type { OnlineAccountResult } from './online/runtime';
import type { OnlineStatus } from './online/status';
import { unconfiguredStatus } from './online/status';
import type { SyncScreen } from './online/sync-engine';

type AudioValue = Awaited<ReturnType<ManagementClient['getAudio']>>;
interface ReplyEnvelope { requestId: string; accepted: boolean; snapshot?: unknown; result?: unknown; reason?: string }
class NativeManagementClient implements ManagementClient {
  private readonly rpc: NativeRpc<ReplyEnvelope>;
  private readonly clientId = crypto.randomUUID();
  private sequence = 0;
  constructor() {
    this.rpc = new NativeRpc<ReplyEnvelope>(
      receive => listen<unknown>('management://reply', event => receive(event.payload)).then(off => off),
      async (_requestId, message) => { await invoke('submit_management_message', { message }); },
      5000,
      (value): value is ReplyEnvelope => typeof value === 'object' && value !== null && 'requestId' in value && typeof value.requestId === 'string' && 'accepted' in value && typeof value.accepted === 'boolean',
    );
  }
  private async request(kind: string, data: Record<string, unknown> = {}, timeoutMs?: number): Promise<ReplyEnvelope> {
    const requestId = `${this.clientId}:${++this.sequence}`;
    const { commandRequestId, ...payload } = data;
    const reply = await this.rpc.request(requestId, { kind, clientId: this.clientId, requestId, ...(commandRequestId ? { commandRequestId } : {}), ...payload }, timeoutMs);
    return reply;
  }
  async snapshot() {
    const result = await this.request('snapshot'); if (!result.accepted || !result.snapshot) throw new Error(result.reason ?? 'Could not read current game state.');
    return result.snapshot as Awaited<ReturnType<ManagementClient['snapshot']>>;
  }
  async execute(action: ManagementCommand, revision: number, requestId: string): Promise<ManagementReply> {
    const result = await this.request('command', { commandRequestId: requestId, expectedRevision: revision, action }, 20_000);
    if (!result.snapshot) throw new Error(result.reason ?? 'Command returned no state.');
    return { accepted: result.accepted, requestId, revision: (result.snapshot as { revision: number }).revision, snapshot: result.snapshot as ManagementReply['snapshot'], ...(result.reason ? { reason: result.reason } : {}) };
  }
  async compare(heroId: string, gearId: string): Promise<HeroGearComparison | null> {
    const result = await this.request('compare', { heroId, gearId }); return (result.result as HeroGearComparison | null) ?? null;
  }
  async pause(paused: boolean): Promise<void> { await this.request('pause', { paused }); }
  async getAudio(): Promise<AudioValue> { const result = await this.request('audio-get'); return result.result as AudioValue; }
  async setAudio(value: AudioValue): Promise<void> { await this.request('audio-set', { settings: value }); }
  /** UI sounds play in the game window (the one audio context); a lost cue is harmless. */
  cue(key: string): void { void this.request('cue', { cue: key }).catch(() => undefined); }
  async onlineStatus(): Promise<OnlineStatus> {
    try {
      const result = await this.request('online-status');
      return (result.result as OnlineStatus | undefined) ?? unconfiguredStatus();
    } catch { return unconfiguredStatus(); }
  }
  async onlineAccount(action: OnlineAccountAction): Promise<OnlineAccountResult> {
    const result = await this.request('online-action', { online: action }, 20_000);
    if (!result.result) return { ok: false, status: unconfiguredStatus(), message: result.reason ?? 'Account action failed.' };
    return result.result as OnlineAccountResult;
  }
  onlineScreen(screen: SyncScreen): void { void this.request('online-screen', { screen }).catch(() => undefined); }
  async getCompactPrefs(): Promise<CompactPrefs> { const result = await this.request('compact-get'); return result.result as CompactPrefs; }
  async setCompactPrefs(value: CompactPrefs): Promise<void> { await this.request('compact-set', { prefs: value }); }
  async getReducedMotion(): Promise<boolean> { return presentationReducedMotionPreference(); }
  async setReducedMotion(value: boolean): Promise<void> { setPresentationReducedMotionPreference(value); }
  close(): void {
    this.rpc.close();
    void invoke('hide_management').catch(() => undefined);
  }
  dispose(): void { void this.rpc.dispose(); }
}

const root = document.getElementById('management-app');
if (!root) throw new Error('Management root is missing');
document.body.dataset.reducedMotion = String(presentationReducedMotionPreference());
window.addEventListener('storage', event => {
  if (event.key !== 'taskbar-legends:reduced-motion:v1') return;
  const enabled = event.newValue === 'true'; document.body.dataset.reducedMotion = String(enabled);
  for (const toast of document.querySelectorAll<HTMLElement>('.px-legendary-toast')) toast.dataset.reducedMotion = String(enabled || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));
});
const client = new NativeManagementClient();
const view = new ManagementView(root, client, () => { root.hidden = true; }, { variant: 'native' });
// UI v2 uses only the two approved presets and whole-number zoom.
const fit = (): void => {
  const wide = window.innerWidth >= 1280 && window.innerHeight >= 720, width = wide ? 1280 : 960, height = wide ? 720 : Math.min(640, Math.max(600, window.innerHeight));
  const scale = window.innerWidth >= width * 2 && window.innerHeight >= height * 2 ? 2 : 1;
  root.style.setProperty('--px-v2-scale', String(scale));
  root.style.setProperty('--px-v2-height', `${height}px`);
  root.dataset.preset = wide ? '1280' : '960';
  view.setLayoutPreset(root.dataset.preset);
  root.style.left = `${Math.floor((window.innerWidth - width * scale) / 2)}px`;
  root.style.top = `${Math.floor((window.innerHeight - height * scale) / 2)}px`;
};
window.addEventListener('resize', fit); fit();
let stopOpen: (() => void) | undefined, stopClose: (() => void) | undefined;
let stopLegendary: (() => void) | undefined;
const onVisibility = (): void => { if (document.hidden) view.close(); else void view.open(); };
document.addEventListener('visibilitychange', onVisibility);
void Promise.all([
  listen('management://open', () => { void view.open(); }),
  listen('management://native-close', () => view.close()),
  listen<{ seq: number; message: string; slot?: 'weapon' | 'armor' | 'charm' }>('management://legendary-drop', event => {
    const value = event.payload; if (Number.isSafeInteger(value?.seq) && typeof value.message === 'string') view.presentLegendaryDrop(value.seq, value.message, value.slot);
  }),
]).then(([open, close, legendary]) => { stopOpen = open; stopClose = close; stopLegendary = legendary; });
window.addEventListener('pagehide', () => { document.removeEventListener('visibilitychange', onVisibility); stopOpen?.(); stopClose?.(); stopLegendary?.(); view.dispose(); client.dispose(); }, { once: true });
