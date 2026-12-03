import { describe, expect, it } from 'vitest';
import { createState } from '../src/core/game';
import { ApiClient, ApiError } from '../src/online/api';
import { itemsOf, walletOf } from '../src/online/state';
import type { GameState } from '../src/core/model';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
function saved(state: GameState, revision = 1) {
  return { revision, state, wallet: walletOf(state), items: itemsOf(state), server_time_ms: 1_700_000_000_000 };
}

describe('online API client', () => {
  it('retries a mutating call with the same Idempotency-Key', async () => {
    const keys: string[] = [];
    let attempts = 0;
    const state = createState(1);
    const fetchImpl: typeof fetch = async (_url, init) => {
      keys.push(new Headers(init?.headers).get('Idempotency-Key') ?? '');
      attempts += 1;
      if (attempts < 3) return json(503, { error: 'internal_error', message: 'busy' });
      return json(200, { ...saved(state), results: [] });
    };
    const api = new ApiClient({ baseUrl: 'http://api.test', fetchImpl, attempts: 3, sleep: () => Promise.resolve() });
    const response = await api.sync({ base_revision: 0, idempotency_key: 'idem-key-1', client_id: 'client-1', commands: [] });
    expect(response.revision).toBe(1);
    expect(keys).toEqual(['idem-key-1', 'idem-key-1', 'idem-key-1']);
  });

  it('does not retry a stale revision', async () => {
    const state = createState(1);
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return json(409, { error: 'stale_revision', message: 'stale', server: saved(state, 4) });
    };
    const api = new ApiClient({ baseUrl: 'http://api.test/', fetchImpl, attempts: 3, sleep: () => Promise.resolve() });
    const error = await api.sync({ base_revision: 0, idempotency_key: 'idem-key-2', client_id: 'client-1', commands: [] }).then(() => null, (reason: unknown) => reason);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'stale_revision' });
    expect(calls).toBe(1);
  });
});
