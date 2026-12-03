import { describe, expect, it } from 'vitest';
import { createState } from '../src/core/game';
import { parseState } from '../src/core/model';
import type { GameState } from '../src/core/model';
import type { TextStorage } from '../src/core/save-store';
import { NeedsConnectionError } from '../src/online/api';
import { UNCONFIGURED_DETAIL } from '../src/online/config';
import { itemsOf, walletOf } from '../src/online/state';
import { SyncEngine } from '../src/online/sync-engine';
import type { SaveResponse } from '../src/online/protocol';
import { accountSectionHtml, conflictDialogHtml, loginDialogHtml, syncIndicatorHtml } from '../src/online/ui';
import { connectionBlock, unconfiguredStatus } from '../src/online/status';

const PLAYER = '00000000-0000-4000-8000-000000000001';

function memory(): TextStorage {
  const map = new Map<string, string>();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value); }, removeItem: key => { map.delete(key); } };
}
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
function saved(state: GameState, revision: number): SaveResponse {
  return { revision, state, wallet: walletOf(state), items: itemsOf(state), server_time_ms: 1_700_000_000_000 };
}
function progressed(clears: number): GameState {
  const state = createState(1);
  state.highestCleared = clears;
  state.stats.clears = clears;
  state.progress = { kind: 'PUSHING', stage: clears + 1 };
  return parseState(state);
}

interface Script { guest?: GameState; sync: (body: { base_revision: number; idempotency_key: string; commands: { type: string }[] }, attempt: number) => Response }
function engine(script: Script, attempts = 3) {
  const keys: string[] = [];
  const bodies: { base_revision: number; idempotency_key: string; commands: { type: string }[] }[] = [];
  let syncs = 0;
  let guests = 0;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/auth/guest')) {
      guests += 1;
      const state = script.guest ?? createState(1);
      return json(201, { player_id: PLAYER, token: 'guest-token', ...saved(state, 0) });
    }
    if (url.endsWith('/sync')) {
      const body = JSON.parse(String(init?.body)) as { base_revision: number; idempotency_key: string; commands: { type: string }[] };
      keys.push(new Headers(init?.headers).get('Idempotency-Key') ?? '');
      bodies.push(body);
      syncs += 1;
      return script.sync(body, syncs);
    }
    return json(404, { error: 'not_found', message: url });
  };
  let n = 0;
  const sync = new SyncEngine({
    envUrl: 'http://api.test', storage: memory(), cacheKey: 'online-cache', fetchImpl, attempts,
    sleep: () => Promise.resolve(), schedule: () => ({ cancel() { /* tests flush by hand */ } }),
    uuid: () => `key-${String(++n).padStart(8, '0')}`, now: () => 1_700_000_000_000,
  });
  return { sync, keys, bodies, get guests() { return guests; } };
}

describe('sync engine', () => {
  it('batches queued stage claims into one sync and replays them with the same key', async () => {
    const fail = 2;
    const { sync, keys, bodies } = engine({
      sync: (body, attempt) => {
        if (attempt <= fail) throw new Error('offline');
        return json(200, { ...saved(progressed(2), body.base_revision + 1), results: [] });
      },
    }, 2);
    await sync.start();
    sync.noteLocal({ state: progressed(2), savedAtMs: 10, remainderMs: 0 });
    await expect(sync.flush('manual')).resolves.toBeUndefined();
    expect(sync.status().phase).toBe('offline');
    expect(bodies[0]?.commands.map(command => command.type)).toEqual(['stage_claim', 'stage_claim']);
    await sync.flush('manual');
    expect(sync.status().phase).toBe('synced');
    expect(keys.every(key => key === keys[0])).toBe(true);
    expect(keys.length).toBeGreaterThan(1);
    expect(bodies.at(-1)?.commands).toHaveLength(2);
  });

  it('enters a conflict on 409 and can keep either side', async () => {
    const cloud = createState(1);
    const device = () => engine({
      sync: body => body.base_revision === 7 ? json(200, { ...saved(progressed(2), 8), results: [] }) : json(409, { error: 'stale_revision', message: 'stale', server: saved(cloud, 7) }),
    });
    const keptCloud = device();
    await keptCloud.sync.start();
    keptCloud.sync.noteLocal({ state: progressed(2), savedAtMs: 20, remainderMs: 0 });
    await keptCloud.sync.flush('manual');
    expect(keptCloud.sync.status().phase).toBe('conflict');
    expect(keptCloud.sync.status().conflict?.device.highestStage).toBe(2);
    expect(keptCloud.sync.status().conflict?.cloud.revision).toBe(7);
    expect(keptCloud.sync.status().conflict?.cloud.device).toBe('Cloud');
    await keptCloud.sync.resolve('cloud');
    expect(keptCloud.sync.status().phase).toBe('synced');
    expect(keptCloud.sync.loadSave()?.state.highestCleared).toBe(0);
    expect(keptCloud.bodies.filter(body => body.base_revision === 7)).toHaveLength(0);

    const keptDevice = device();
    await keptDevice.sync.start();
    keptDevice.sync.noteLocal({ state: progressed(2), savedAtMs: 20, remainderMs: 0 });
    await keptDevice.sync.flush('manual');
    await keptDevice.sync.resolve('device');
    expect(keptDevice.sync.status().phase).toBe('synced');
    expect(keptDevice.bodies.some(body => body.base_revision === 7)).toBe(true);
    expect(keptDevice.sync.loadSave()?.state.highestCleared).toBe(2);
  });

  it('disables pulls and enhances while offline and leaves local play alone when no API URL is set', async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => { calls += 1; throw new Error('offline'); };
    const offline = new SyncEngine({
      envUrl: 'http://api.test', storage: memory(), cacheKey: 'cache', fetchImpl,
      schedule: () => ({ cancel() { /* no timer */ } }), uuid: () => 'key-00000001',
    });
    await expect(offline.perform([{ type: 'pull', ticket: 'normal' }])).rejects.toBeInstanceOf(NeedsConnectionError);
    await expect(offline.perform([{ type: 'gear_enhance', gear_id: 'itm_00000001_00000001' } as never])).rejects.toThrow('Needs connection');
    await expect(offline.perform([{ type: 'rune_enhance', rune_id: 'run_00000001_00000001' } as never])).rejects.toThrow('Needs connection');
    expect(calls).toBe(0);
    expect(offline.blockReason()).toBe('Needs connection');

    const local = new SyncEngine({ storage: memory(), cacheKey: 'cache', schedule: () => ({ cancel() { /* no timer */ } }) });
    expect(local.enabled).toBe(false);
    expect(local.status().label).toBe('Server not configured');
    expect(local.status().detail).toBe(UNCONFIGURED_DETAIL);
    expect(local.blockReason()).toBeNull();
    expect(connectionBlock(local.status())).toBeNull();
    expect(accountSectionHtml(local.status(), { advanced: false, apiValue: '' })).toContain('Server not configured - playing offline, progress saved on this device only');
    expect(syncIndicatorHtml(local.status())).toContain('Server not configured');
  });
});

describe('online account markup', () => {
  it('renders the conflict prompt and the login form without a server', () => {
    const view = conflictDialogHtml({
      device: { revision: 4, highestStage: 12, partyPower: 840, updatedAt: 1_700_000_000_000, device: 'This device' },
      cloud: { revision: 7, highestStage: 9, partyPower: 620, updatedAt: 1_699_000_000_000, device: 'Cloud' },
    });
    expect(view).toContain('Progress conflict');
    expect(view).toContain('This device');
    expect(view).toContain('Cloud');
    expect(view).toContain('Keep this device');
    expect(view).toContain('Keep cloud');
    expect(view).toContain('840');
    expect(view).toContain('role="dialog"');
    const login = loginDialogHtml({ mode: 'sign-in', email: 'ada@example.com', password: 'secret', error: '', googlePending: false });
    expect(login).toContain('Sign in');
    expect(login).toContain('Continue with Google');
    expect(login).toContain('ada@example.com');
    expect(login).toContain('value="secret"');
    expect(unconfiguredStatus().detail).toBe(UNCONFIGURED_DETAIL);
  });
});
