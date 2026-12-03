import type { SaveData } from '../core/save';
import { decodeSave, encodeSave } from '../core/save';
import type { TextStorage } from '../core/save-store';
import type { GameState } from '../core/model';
import { parseState } from '../core/model';
import type { Command, SaveResponse, SyncRequest, SyncResponse } from './protocol';
import { ApiClient, ApiError, NeedsConnectionError } from './api';
import { applyAuthoritative, conflictCard } from './apply';
import { stageClaimsSince } from './claims';
import type { ClaimCursor } from './claims';
import { resolveApiUrl, resolveNeonAuthUrl, SYNC_INTERVAL_MS, writeApiUrlOverride } from './config';
import { NeonAuthClient } from './neon';
import { connectionBlock, syncLabel, unconfiguredStatus } from './status';
import type { ConflictView, OnlineStatus, SyncPhase } from './status';
import type { applyOffline } from '../core/save';

const FORMAT = 'taskbar-legends-online-v1';
const MAX_COMMANDS = 32;
export type SyncScreen = 'items' | 'runes' | 'recruit' | 'enhance';
interface PendingCommand { id: string; command: Command }
interface Identity { playerId: string; token: string; authUserId: string | null; email: string | null }
interface CacheRecord {
  format: typeof FORMAT;
  revision: number;
  clientId: string;
  savedAtMs: number;
  remainderMs: number;
  save: ReturnType<typeof encodeSave> | null;
  pending: PendingCommand[];
  cursor: ClaimCursor;
  lastSyncedAt: number | null;
  dirty: boolean;
  identity: Identity | null;
  localWrites: number;
}
interface Inflight { key: string; body: SyncRequest; ids: string[] }
export interface SyncEngineOptions {
  envUrl?: string;
  neonAuthUrl?: string;
  storage: TextStorage;
  cacheKey: string;
  now?: () => number;
  uuid?: () => string;
  intervalMs?: number;
  fetchImpl?: typeof fetch;
  attempts?: number;
  sleep?: (ms: number) => Promise<void>;
  schedule?: (fn: () => void, ms: number) => { cancel(): void };
  getState?: () => SaveData | null;
  onState?: (data: SaveData) => void;
  onOfflineClaim?: (result: ReturnType<typeof applyOffline>, beforeSeq: number) => void;
}

function emptyRecord(clientId: string): CacheRecord {
  return { format: FORMAT, revision: 0, clientId, savedAtMs: 0, remainderMs: 0, save: null, pending: [], cursor: { highestCleared: 0, statsClears: 0 }, lastSyncedAt: null, dirty: false, identity: null, localWrites: 0 };
}

export class SyncEngine {
  private readonly storage: TextStorage;
  private readonly cacheKey: string;
  private readonly now: () => number;
  private readonly uuid: () => string;
  private readonly intervalMs: number;
  private readonly schedule: (fn: () => void, ms: number) => { cancel(): void };
  private record: CacheRecord;
  private state: GameState | null = null;
  private api: ApiClient | null = null;
  private neon: NeonAuthClient | null = null;
  private envUrl: string | undefined;
  private neonAuthUrl: string;
  private inflight: Inflight | null = null;
  private holding = false;
  private sending = false;
  private reachable = false;
  private confirmedKey: string | null = null;
  private started = false;
  private conflict: { view: ConflictView; server: SaveResponse } | null = null;
  private forced: OnlineStatus | null = null;
  private timer: { cancel(): void } | null = null;
  private flight: Promise<void> | null = null;
  private tail: Promise<void> = Promise.resolve();
  private lastResponse: SyncResponse | null = null;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly attempts: number | undefined;
  private readonly sleep: ((ms: number) => Promise<void>) | undefined;
  readonly getState: (() => SaveData | null) | undefined;
  onState: ((data: SaveData) => void) | undefined;
  onOfflineClaim: ((result: ReturnType<typeof applyOffline>, beforeSeq: number) => void) | undefined;

  constructor(options: SyncEngineOptions) {
    this.storage = options.storage;
    this.cacheKey = options.cacheKey;
    this.now = options.now ?? Date.now;
    this.uuid = options.uuid ?? (() => crypto.randomUUID());
    this.intervalMs = options.intervalMs ?? SYNC_INTERVAL_MS;
    this.schedule = options.schedule ?? ((fn, ms) => { const id = setInterval(fn, ms); return { cancel: () => clearInterval(id) }; });
    this.fetchImpl = options.fetchImpl;
    this.attempts = options.attempts;
    this.sleep = options.sleep;
    this.getState = options.getState;
    this.onState = options.onState;
    this.onOfflineClaim = options.onOfflineClaim;
    this.envUrl = options.envUrl;
    this.neonAuthUrl = resolveNeonAuthUrl(options.neonAuthUrl);
    this.record = emptyRecord(this.uuid());
    this.readDisk();
    this.retarget(resolveApiUrl(this.envUrl, this.storage), false);
  }

  get enabled(): boolean { return this.api !== null; }
  get clientId(): string { return this.record.clientId; }

  status(): OnlineStatus { return this.forced ?? this.computeStatus(); }

  blockReason(): string | null { return connectionBlock(this.status()); }

  loadSave(): SaveData | null {
    if (!this.state) return null;
    return { state: this.state, savedAtMs: this.record.savedAtMs, remainderMs: this.record.remainderMs };
  }

  noteLocal(data: SaveData): void {
    if (!this.api || this.holding) return;
    const state = parseState(data.state);
    const claims = stageClaimsSince(state, this.record.cursor);
    for (const command of claims.commands) this.record.pending.push({ id: this.uuid(), command });
    this.record.cursor = claims.cursor;
    this.state = state;
    this.record.savedAtMs = data.savedAtMs;
    this.record.remainderMs = data.remainderMs;
    this.record.localWrites += 1;
    this.record.dirty = this.fingerprint(state) !== this.confirmedKey || this.record.pending.length > 0;
    this.persist();
  }

  async start(): Promise<void> {
    if (this.started || !this.api) return;
    this.started = true;
    await this.bootstrap();
    this.timer = this.schedule(() => { void this.flush('interval'); }, this.intervalMs);
  }

  stop(): void { this.timer?.cancel(); this.timer = null; this.started = false; }

  noteScreen(screen: SyncScreen): void { if (this.api && screen) void this.flush('screen'); }
  onPageHide(): void { if (this.api) void this.flush('hide'); }
  onHidden(): void { if (this.api) void this.flush('hide'); }

  async flush(reason: 'interval' | 'screen' | 'hide' | 'manual' | 'perform' = 'manual'): Promise<void> {
    if (!this.api) return;
    // Chain behind an in-flight batch so a pull queued during that batch is sent next, not dropped.
    const run = this.tail.then(() => this.flushOnce(reason));
    this.tail = run.then(() => undefined, () => undefined);
    this.flight = run;
    try { await run; } finally { if (this.flight === run) this.flight = null; }
  }

  async perform(commands: Command[]): Promise<SyncResponse> {
    if (!this.api) throw new NeedsConnectionError('Server not configured');
    const blocked = commands.some(command => command.type === 'pull' || command.type === 'gear_enhance' || command.type === 'rune_enhance');
    if (blocked) {
      const reason = this.blockReason();
      if (reason) throw new NeedsConnectionError(reason);
    } else if (!this.reachable || !this.record.identity) {
      for (const command of commands) this.enqueue(command);
      this.persist();
      throw new NeedsConnectionError('Needs connection');
    }
    for (const command of commands) this.enqueue(command);
    this.persist();
    await this.flush('perform');
    if (this.conflict) throw new NeedsConnectionError('Resolve the progress conflict before continuing.');
    if (!this.lastResponse) throw new ApiError(0, 'network', 'Sync failed');
    return this.lastResponse;
  }

  async claimOffline(): Promise<ReturnType<typeof applyOffline> | null> {
    if (!this.api || !this.reachable || !this.record.identity || this.conflict) {
      if (this.api && !this.record.pending.some(entry => entry.command.type === 'offline_claim')) this.enqueue({ type: 'offline_claim' });
      return null;
    }
    try {
      const response = await this.perform([{ type: 'offline_claim' }]);
      const result = response.results.find(entry => entry.type === 'offline_claim');
      return result?.type === 'offline_claim' ? result.result : null;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'offline_required') return null;
      if (error instanceof NeedsConnectionError) return null;
      return null;
    }
  }

  async resolve(choice: 'device' | 'cloud'): Promise<void> {
    const conflict = this.conflict;
    if (!conflict || !this.api) return;
    if (choice === 'cloud') {
      this.conflict = null;
      this.record.pending = [];
      this.inflight = null;
      this.adopt(conflict.server, 'replace');
      return;
    }
    this.record.revision = conflict.server.revision;
    this.conflict = null;
    this.inflight = null;
    this.persist();
    await this.flush('manual');
  }

  async signUp(email: string, password: string): Promise<void> { await this.linkSession(await this.auth().signUp(email, password)); }
  async signIn(email: string, password: string): Promise<void> { await this.linkSession(await this.auth().signIn(email, password)); }
  async signInGoogle(callbackURL: string): Promise<string | null> {
    const social = await this.auth().signInSocial('google', callbackURL);
    if (social.session) { await this.linkSession(social.session); return null; }
    return social.url;
  }
  async completeGoogle(): Promise<void> { await this.linkSession(await this.auth().jwt()); }
  async signOut(): Promise<void> {
    if (!this.api) return;
    try { await this.flush('manual'); } catch { /* a failed flush still ends the local session */ }
    this.record.identity = null;
    this.record.pending = [];
    this.record.localWrites = 0;
    this.record.revision = 0;
    this.record.dirty = false;
    this.state = null;
    this.confirmedKey = null;
    this.inflight = null;
    this.conflict = null;
    this.reachable = false;
    this.persist();
    await this.bootstrap();
  }

  async setApiUrl(value: string): Promise<void> {
    writeApiUrlOverride(this.storage, value);
    const next = resolveApiUrl(this.envUrl, this.storage);
    const changed = (next ?? '') !== (this.api?.baseUrl ?? '');
    if (!changed) return;
    this.stop();
    // noteLocal no-ops until an API client exists, so capture the live game after retarget.
    const live = this.state ? null : this.getState?.() ?? null;
    this.retarget(next, true);
    if (live && this.api) this.noteLocal(live);
    if (this.api) await this.start();
  }

  debugForce(phase: SyncPhase | null, pending = 3): void {
    if (!phase) { this.forced = null; return; }
    const base = this.api ? this.computeStatus() : unconfiguredStatus();
    const count = phase === 'pending' ? pending : 0;
    this.forced = {
      ...base, phase, pending: count, label: syncLabel(phase, count),
      configured: phase !== 'unconfigured', reachable: phase !== 'offline' && phase !== 'unconfigured' && phase !== 'conflict',
      needsConnection: phase === 'offline' || phase === 'conflict', detail: phase === 'unconfigured' ? unconfiguredStatus().detail : null,
      conflict: phase === 'conflict' ? base.conflict ?? sampleConflict(this.now()) : null,
    };
  }

  debugConflict(view?: ConflictView): void {
    const conflict = view ?? sampleConflict(this.now());
    const base = this.forced ?? this.computeStatus();
    this.forced = { ...base, phase: 'conflict', label: syncLabel('conflict'), conflict, needsConnection: true, configured: true, detail: null };
  }

  discardCache(): void {
    const clientId = this.record.clientId;
    const identity = this.record.identity;
    this.record = emptyRecord(clientId);
    this.record.identity = identity;
    this.state = null;
    this.confirmedKey = null;
    this.conflict = null;
    this.inflight = null;
    this.persist();
  }

  private computeStatus(): OnlineStatus {
    if (!this.api) return unconfiguredStatus();
    const pending = this.pendingCount();
    const phase: SyncPhase = this.conflict ? 'conflict' : this.sending ? 'syncing' : !this.reachable || !this.record.identity ? 'offline' : pending > 0 ? 'pending' : 'synced';
    return {
      phase, label: syncLabel(phase, pending), detail: null, pending, lastSyncedAt: this.record.lastSyncedAt, revision: this.record.revision,
      apiUrl: this.api?.baseUrl ?? null,
      playerId: this.record.identity?.playerId ?? null, email: this.record.identity?.email ?? null, authUserId: this.record.identity?.authUserId ?? null,
      configured: true, reachable: this.reachable && !!this.record.identity, needsConnection: !this.reachable || !this.record.identity || !!this.conflict,
      conflict: this.conflict?.view ?? null,
    };
  }

  private pendingCount(): number {
    const queued = this.record.pending.length;
    if (queued > 0) return queued;
    return this.record.dirty ? 1 : 0;
  }

  private auth(): NeonAuthClient {
    this.neon ??= new NeonAuthClient({ baseUrl: this.neonAuthUrl, fetchImpl: this.fetchImpl });
    return this.neon;
  }

  private retarget(url: string | null, resetRuntime: boolean): void {
    if (!url) { this.api = null; this.reachable = false; return; }
    this.api = new ApiClient({ baseUrl: url, fetchImpl: this.fetchImpl, attempts: this.attempts, sleep: this.sleep, token: () => this.record.identity?.token ?? null });
    this.neon = new NeonAuthClient({ baseUrl: this.neonAuthUrl, fetchImpl: this.fetchImpl });
    if (resetRuntime) { this.reachable = false; this.conflict = null; this.inflight = null; }
  }

  private readDisk(): void {
    const raw = this.storage.getItem(this.cacheKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as CacheRecord;
      if (parsed.format !== FORMAT || !parsed.clientId) return;
      this.record = { ...emptyRecord(parsed.clientId), ...parsed, pending: parsed.pending ?? [], cursor: parsed.cursor ?? { highestCleared: 0, statsClears: 0 } };
      if (parsed.save) {
        const decoded = decodeSave(parsed.save);
        this.state = decoded.state;
        this.record.savedAtMs = decoded.savedAtMs;
        this.record.remainderMs = decoded.remainderMs;
        if (!parsed.dirty) this.confirmedKey = this.fingerprint(decoded.state);
      }
    } catch { /* a damaged online cache is ignored; the next guest session replaces it */ }
  }

  private persist(): void {
    this.record.save = this.state ? encodeSave({ state: this.state, savedAtMs: this.record.savedAtMs, remainderMs: this.record.remainderMs }) : null;
    this.storage.setItem(this.cacheKey, JSON.stringify(this.record));
  }

  private enqueue(command: Command): void {
    if (command.type === 'offline_claim' && this.record.pending.some(entry => entry.command.type === 'offline_claim')) return;
    this.record.pending.push({ id: this.uuid(), command });
    this.record.dirty = true;
  }

  private capture(): void {
    const live = this.getState?.();
    if (live) this.noteLocal(live);
  }

  private async bootstrap(): Promise<void> {
    if (!this.api) return;
    try {
      if (!this.record.identity?.token) {
        const guest = await this.api.guest(this.uuid());
        this.record.identity = { playerId: guest.player_id, token: guest.token, authUserId: null, email: null };
        this.reachable = true;
        if (this.record.localWrites > 0 && this.state) this.noteConflict(this.state, this.record.savedAtMs, guest);
        else this.adopt(guest, 'replace');
        return;
      }
      const remote = await this.api.save();
      this.reachable = true;
      if (!this.state) this.adopt(remote, 'replace');
      else if (remote.revision !== this.record.revision && (this.record.dirty || this.record.pending.length > 0)) this.noteConflict(this.state, this.record.savedAtMs, remote);
      else if (remote.revision !== this.record.revision) this.adopt(remote, 'replace');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) { this.record.identity = null; this.persist(); }
      this.reachable = false;
    }
  }

  private async linkSession(session: { jwt: string; email: string | null }): Promise<void> {
    if (!this.api) throw new NeedsConnectionError('Server not configured');
    if (!this.record.identity) await this.bootstrap();
    const linked = await this.api.link(session.jwt, this.uuid());
    let authUserId: string | null;
    try { authUserId = (await this.api.me()).auth_user_id; } catch { authUserId = session.email ? 'linked' : null; }
    const same = linked.player_id === this.record.identity?.playerId;
    this.record.identity = { playerId: linked.player_id, token: linked.token, authUserId, email: session.email };
    this.reachable = true;
    if (!same && this.state && (this.record.dirty || this.record.pending.length > 0)) this.noteConflict(this.state, this.record.savedAtMs, linked);
    else this.adopt(linked, 'replace');
  }

  private noteConflict(local: GameState, updatedAt: number, server: SaveResponse): void {
    const cloud = parseState(server.state);
    this.conflict = {
      server, view: {
        device: conflictCard(local, this.record.revision, updatedAt, `This device · ${this.record.clientId.slice(0, 8)}`),
        cloud: conflictCard(cloud, server.revision, server.server_time_ms, 'Cloud'),
      },
    };
    this.persist();
  }

  private adopt(server: SaveResponse, mode: 'merge' | 'replace'): void {
    const remote = parseState(server.state);
    const applied = this.state ? applyAuthoritative(this.state, remote, mode) : remote;
    this.state = applied;
    this.record.revision = server.revision;
    this.record.savedAtMs = Math.max(this.record.savedAtMs, server.server_time_ms);
    this.record.lastSyncedAt = this.now();
    this.record.dirty = false;
    this.confirmedKey = this.fingerprint(applied);
    if (this.record.pending.every(entry => entry.command.type !== 'stage_claim')) this.record.cursor = { highestCleared: applied.highestCleared, statsClears: applied.stats.clears };
    this.reachable = true;
    this.persist();
    const data = this.loadSave();
    if (data) this.onState?.(data);
  }

  private async flushOnce(reason: 'interval' | 'screen' | 'hide' | 'manual' | 'perform'): Promise<void> {
    if (!this.api || this.conflict) return;
    if (!this.record.identity) { await this.bootstrap(); if (!this.record.identity || this.conflict) return; }
    this.capture();
    const force = reason === 'manual' || reason === 'perform' || reason === 'hide';
    if (!this.inflight && this.record.pending.length === 0 && !this.record.dirty && !force) {
      if (reason === 'interval' || reason === 'screen') await this.refreshRemote();
      return;
    }
    if (!this.state) return;
    const batch = this.inflight ?? this.freezeBatch(this.state);
    this.inflight = batch;
    this.sending = true;
    this.holding = true;
    this.persist();
    try {
      const response = await this.api.sync(batch.body, { keepalive: reason === 'hide' });
      this.reachable = true;
      this.record.pending = this.record.pending.filter(entry => !batch.ids.includes(entry.id));
      this.inflight = null;
      this.lastResponse = response;
      const beforeSeq = this.state?.eventSeq ?? 0;
      this.adopt(response, reason === 'perform' ? 'replace' : 'merge');
      this.publishOffline(response, beforeSeq);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'stale_revision' && error.server && this.state) {
        this.inflight = null;
        this.noteConflict(this.state, this.record.savedAtMs, error.server);
        this.reachable = true;
        return;
      }
      if (error instanceof ApiError && error.code === 'idempotency_mismatch') this.inflight = null;
      if (error instanceof ApiError && (error.code === 'invalid_claim' || error.code === 'invalid_command')) {
        this.inflight = null;
        this.record.pending = this.record.pending.filter(entry => entry.command.type !== 'stage_claim');
        this.persist();
      }
      if (!(error instanceof ApiError) || error.code === 'network' || error.code === 'timeout' || error.status === 0) this.reachable = false;
      this.lastResponse = null;
      if (reason === 'perform') throw error;
    } finally { this.sending = false; this.holding = false; }
  }

  private fingerprint(state: GameState): string {
    return JSON.stringify(encodeSave({ state, savedAtMs: 0, remainderMs: 0 }));
  }

  private freezeBatch(state: GameState): Inflight {
    const chosen = this.record.pending.slice(0, MAX_COMMANDS);
    const body: SyncRequest = {
      base_revision: this.record.revision, idempotency_key: this.uuid(), client_id: this.record.clientId,
      snapshot: parseState(state), commands: chosen.map(entry => entry.command),
    };
    return { key: body.idempotency_key, body, ids: chosen.map(entry => entry.id) };
  }

  private async refreshRemote(): Promise<void> {
    if (!this.api || !this.record.identity) return;
    try {
      const remote = await this.api.save();
      this.reachable = true;
      if (remote.revision !== this.record.revision) {
        if ((this.record.dirty || this.record.pending.length > 0) && this.state) this.noteConflict(this.state, this.record.savedAtMs, remote);
        else this.adopt(remote, 'replace');
      }
    } catch (error) {
      if (error instanceof ApiError && (error.code === 'network' || error.code === 'timeout')) this.reachable = false;
    }
  }

  private publishOffline(response: SyncResponse, beforeSeq: number): void {
    const result = response.results.find(entry => entry.type === 'offline_claim');
    if (result?.type === 'offline_claim' && result.result.seconds >= 1) this.onOfflineClaim?.(result.result, beforeSeq);
  }
}

function sampleConflict(now: number): ConflictView {
  const card = { revision: 4, highestStage: 12, partyPower: 840, updatedAt: now - 60_000, device: 'This device' };
  return { device: card, cloud: { revision: 7, highestStage: 9, partyPower: 620, updatedAt: now - 3_600_000, device: 'Cloud' } };
}
