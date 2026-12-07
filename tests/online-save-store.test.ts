import { describe, expect, it } from 'vitest';
import { createState } from '../src/core/game';
import { parseState } from '../src/core/model';
import { TextSaveStore } from '../src/core/save-store';
import type { TextStorage } from '../src/core/save-store';
import { UNCONFIGURED_DETAIL } from '../src/online/config';
import { resolveApiUrl } from '../src/online/config';
import { OnlineSaveStore, RoutedSaveStore } from '../src/online/save-store';
import { SyncEngine } from '../src/online/sync-engine';

function memory(): TextStorage {
  const map = new Map<string, string>();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value); }, removeItem: key => { map.delete(key); } };
}

describe('online save store', () => {
  it('round-trips the local cache while the server is configured', async () => {
    const storage = memory();
    const engine = new SyncEngine({
      envUrl: 'http://api.test', storage, cacheKey: 'online-cache',
      schedule: () => ({ cancel() { /* no timer */ } }),
    });
    const store = new OnlineSaveStore(engine, storage, 'online-cache');
    const state = createState(4);
    await store.save({ state, savedAtMs: 80, remainderMs: 12 });
    const loaded = await store.load();
    expect(loaded?.savedAtMs).toBe(80);
    expect(loaded?.remainderMs).toBe(12);
    expect(loaded?.state).toEqual(parseState(state));
    const again = new OnlineSaveStore(new SyncEngine({ envUrl: 'http://api.test', storage, cacheKey: 'online-cache', schedule: () => ({ cancel() { /* no timer */ } }) }), storage, 'online-cache');
    expect((await again.load())?.state.gold).toBe(state.gold);
  });

  it('keeps the ordinary local save when no API URL is configured', async () => {
    const storage = memory();
    storage.setItem('taskbar-legends:api-url', '');
    expect(resolveApiUrl('http://from-env.test', storage)).toBeNull();
    const engine = new SyncEngine({ envUrl: 'http://from-env.test', storage, cacheKey: 'online-cache', schedule: () => ({ cancel() { /* no timer */ } }) });
    const local = new TextSaveStore(storage, 'local-save');
    const routed = new RoutedSaveStore(engine, local, new OnlineSaveStore(engine, storage, 'online-cache'));
    const state = createState(2);
    await routed.save({ state, savedAtMs: 5, remainderMs: 1 });
    expect(storage.getItem('local-save')).toContain('"version":4');
    expect(storage.getItem('online-cache')).toBeNull();
    expect(engine.status().detail).toBe(UNCONFIGURED_DETAIL);
    expect((await routed.load())?.state.seed).toBe(state.seed);
  });
});
