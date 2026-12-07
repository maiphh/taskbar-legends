import { Pool, neonConfig, type PoolClient } from '@neondatabase/serverless';
import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JWK } from 'jose';
import { z } from 'zod';
import { createState } from '../../src/core/game';
import { parseState, type GameState } from '../../src/core/model';
import { migrateProgression } from '../../src/core/save';
import { mergeClientSnapshot, itemsOf, walletKeys, materialKeys, currencyBalance, setCurrencyBalance, walletOf } from '../../src/online/state';
import { commandSchema, commandResultSchema, linkRequestSchema, syncRequestSchema, type Command, type ErrorCode, type SaveResponse, type SyncRequest, type SyncResponse } from '../../src/online/protocol';
import { CommandError, runCommand } from './commands';

export interface Env { DATABASE_URL: string; GUEST_TOKEN_SECRET: string; NEON_AUTH_JWKS_URL: string; NEON_AUTH_JWKS_JSON?: string; NEON_AUTH_BASE_URL: string; ALLOWED_ORIGINS: string; }
const encoder = new TextEncoder();
const json = (value: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function signToken(playerId: string, secret: string) {
  const payload = base64(encoder.encode(JSON.stringify({ playerId, exp: Date.now() + 365 * 86400000 })));
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${payload}.${base64(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload))))}`;
}
async function verifyToken(token: string, secret: string): Promise<string | null> {
  try {
    const [payload, mac] = token.split('.'); if (!payload || !mac) return null;
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('HMAC', key, decode(mac), encoder.encode(payload))) return null;
    const parsed = JSON.parse(new TextDecoder().decode(decode(payload))) as { playerId: string; exp: number };
    return parsed.exp > Date.now() && z.string().uuid().safeParse(parsed.playerId).success ? parsed.playerId : null;
  } catch { return null; }
}
export async function authUser(jwt: string, env: Env): Promise<string> {
  const jwks = env.NEON_AUTH_JWKS_JSON ? createLocalJWKSet(JSON.parse(env.NEON_AUTH_JWKS_JSON) as { keys: JWK[] }) : createRemoteJWKSet(new URL(env.NEON_AUTH_JWKS_URL));
  const { payload } = await jwtVerify(jwt, jwks, { clockTolerance: 5 });
  if (!payload.sub) throw new Error('JWT missing subject');
  return payload.sub;
}
function allowed(origin: string | null, env: Env) {
  if (!origin) return null;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return env.ALLOWED_ORIGINS.split(',').map(value => value.trim()).includes(origin) ? origin : null;
}
function cors(request: Request, env: Env) {
  const origin = allowed(request.headers.get('Origin'), env);
  return origin ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Idempotency-Key', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin' } : {};
}
function failure(code: ErrorCode, message: string, status: number, server?: SaveResponse) { return json({ error: code, message, ...(server ? { server } : {}) }, status); }
async function digest(value: unknown) { return base64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(value))))); }
const rngFields = ['seed', 'rng', 'enhanceRng', 'runeRng', 'runeEnhanceRng', 'pity', 'pityLegendary', 'pityNewHero', 'elite', 'gearSinceLegendary', 'gearLegendaryFound', 'farmChestDry', 'nextGearId', 'nextRuneId'] as const;
function rngOf(state: GameState) { return Object.fromEntries(rngFields.map(key => [key, state[key]])); }
function publicState(state: GameState): GameState { const view = structuredClone(state); view.rng = 0; view.enhanceRng = 0; view.runeRng = 0; view.runeEnhanceRng = 0; view.elite.rng = 0; return view; }
function publicSave(save: SaveResponse): SaveResponse { const state = publicState(save.state); return { revision: save.revision, state, wallet: walletOf(state), items: itemsOf(state), server_time_ms: save.server_time_ms }; }
function loadRows(row: { blob: GameState; revision: string | number; last_server_ts: Date; }, wallets: { currency: string; balance: string }[], items: { kind: string; data: unknown }[], rng: { state: Record<string, unknown> }, progress: { best_stage: number }): GameState {
  // Blobs written before 1.17.0 still carry stars/Anoint/Acolytes/Essence; upgrade them the same way a local save is upgraded.
  const blob = { ...migrateProgression(row.blob as unknown as Record<string, unknown>), version: 4 } as unknown as GameState;
  const state = { ...blob, ...rng.state, highestCleared: progress.best_stage, inventory: items.filter(item => item.kind === 'gear').map(item => item.data), runes: items.filter(item => item.kind === 'rune').map(item => item.data) } as GameState;
  for (const item of wallets) setCurrencyBalance(state, item.currency, Number(item.balance));
  return parseState(state);
}
async function current(client: PoolClient, playerId: string, now: number): Promise<SaveResponse & { lastServerMs: number; lastStageMs: number }> {
  const save = await client.query('SELECT blob, revision, last_server_ts FROM saves WHERE player_id=$1', [playerId]);
  const wallet = await client.query('SELECT currency,balance FROM wallets WHERE player_id=$1', [playerId]);
  const items = await client.query('SELECT kind,data FROM items WHERE player_id=$1 ORDER BY created_at,id', [playerId]);
  const rng = await client.query('SELECT state FROM rng_state WHERE player_id=$1', [playerId]);
  const stage = await client.query('SELECT best_stage, updated_at FROM stage_progress WHERE player_id=$1', [playerId]);
  if (!save.rows[0] || !rng.rows[0] || !stage.rows[0]) throw new Error('Player state missing');
  const state = loadRows(save.rows[0], wallet.rows, items.rows, rng.rows[0], stage.rows[0]);
  return { revision: Number(save.rows[0].revision), state, wallet: walletOf(state), items: itemsOf(state), server_time_ms: now,
    lastServerMs: new Date(save.rows[0].last_server_ts).getTime(), lastStageMs: new Date(stage.rows[0].updated_at).getTime() };
}
async function createPlayer(client: PoolClient, now: number) {
  const playerId = crypto.randomUUID(), seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
  const state = createState(seed);
  state.rng = crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
  state.enhanceRng = crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
  state.runeRng = crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
  state.runeEnhanceRng = crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
  state.elite.rng = crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
  await client.query('INSERT INTO players(id) VALUES ($1)', [playerId]);
  await client.query('INSERT INTO saves(player_id,blob,last_server_ts) VALUES ($1,$2,to_timestamp($3/1000.0))', [playerId, JSON.stringify(state), now]);
  for (const currency of [...walletKeys, ...materialKeys]) {
    const balance = currencyBalance(state, currency);
    await client.query('INSERT INTO wallets(player_id,currency,balance) VALUES ($1,$2,$3)', [playerId, currency, balance]);
    if (balance) await client.query('INSERT INTO wallet_ledger(player_id,currency,delta,balance_after,reason,idem_key) VALUES ($1,$2,$3,$4,$5,$6)', [playerId, currency, balance, balance, 'starter', 'starter']);
  }
  for (const item of state.inventory) await client.query('INSERT INTO items(id,player_id,kind,data,created_by_txn) VALUES ($1,$2,$3,$4,$5)', [item.id, playerId, 'gear', JSON.stringify(item), 'starter']);
  await client.query('INSERT INTO rng_state(player_id,seed,state) VALUES ($1,$2,$3)', [playerId, seed, JSON.stringify(rngOf(state))]);
  await client.query('INSERT INTO gacha_state(player_id,pity,elite,pulls) VALUES ($1,$2,$3,$4)', [playerId, state.pity, JSON.stringify(state.elite), 0]);
  await client.query('INSERT INTO stage_progress(player_id,best_stage,updated_at) VALUES ($1,$2,to_timestamp($3/1000.0))', [playerId, 0, now]);
  return { playerId, state };
}
async function persist(client: PoolClient, playerId: string, key: string, before: GameState, after: GameState, now: number, stageClaimed: boolean) {
  for (const currency of [...walletKeys, ...materialKeys]) {
    const delta = currencyBalance(after, currency) - currencyBalance(before, currency);
    if (!delta) continue;
    const updated = await client.query('UPDATE wallets SET balance=balance+$3 WHERE player_id=$1 AND currency=$2 AND balance+$3>=0 RETURNING balance', [playerId, currency, delta]);
    if (!updated.rowCount) throw new CommandError('insufficient_funds', `Not enough ${currency}`);
    await client.query('INSERT INTO wallet_ledger(player_id,currency,delta,balance_after,reason,idem_key) VALUES ($1,$2,$3,$4,$5,$6)', [playerId, currency, delta, Number(updated.rows[0].balance), 'sync', key]);
  }
  const oldIds = new Set([...before.inventory, ...before.runes].map(item => item.id));
  const newItems = [...after.inventory.map(data => ({ kind: 'gear', data })), ...after.runes.map(data => ({ kind: 'rune', data }))];
  const newIds = new Set(newItems.map(item => item.data.id));
  for (const item of newItems) {
    if (oldIds.has(item.data.id)) await client.query('UPDATE items SET data=$3 WHERE id=$1 AND player_id=$2', [item.data.id, playerId, JSON.stringify(item.data)]);
    else await client.query('INSERT INTO items(id,player_id,kind,data,created_by_txn) VALUES ($1,$2,$3,$4,$5)', [item.data.id, playerId, item.kind, JSON.stringify(item.data), key]);
  }
  for (const id of oldIds) if (!newIds.has(id)) await client.query('DELETE FROM items WHERE id=$1 AND player_id=$2', [id, playerId]);
  await client.query('UPDATE rng_state SET state=$2 WHERE player_id=$1', [playerId, JSON.stringify(rngOf(after))]);
  await client.query('UPDATE gacha_state SET pity=$2,elite=$3,pulls=$4 WHERE player_id=$1', [playerId, after.pity, JSON.stringify(after.elite), after.stats.pulls]);
  if (stageClaimed) await client.query('UPDATE stage_progress SET best_stage=$2,updated_at=to_timestamp($3/1000.0) WHERE player_id=$1', [playerId, after.highestCleared, now]);
  await client.query('UPDATE saves SET blob=$2,last_server_ts=to_timestamp($3/1000.0),updated_at=to_timestamp($3/1000.0) WHERE player_id=$1', [playerId, JSON.stringify(after), now]);
}
async function sync(client: PoolClient, playerId: string, input: SyncRequest, now: number): Promise<Response> {
  await client.query('BEGIN');
  try {
    const player = await client.query('SELECT banned FROM players WHERE id=$1 FOR UPDATE', [playerId]);
    if (!player.rowCount || player.rows[0].banned) { await client.query('ROLLBACK'); return failure('forbidden', 'Player unavailable', 403); }
    const hash = await digest(input);
    const prior = await client.query('SELECT request_hash,response FROM idempotency WHERE player_id=$1 AND key=$2', [playerId, input.idempotency_key]);
    if (prior.rowCount) {
      await client.query('ROLLBACK');
      if (prior.rows[0].request_hash !== hash) return failure('idempotency_mismatch', 'Key was used for a different request', 422);
      return json(prior.rows[0].response);
    }
    const before = await current(client, playerId, now);
    const revised = await client.query('UPDATE saves SET revision=revision+1 WHERE player_id=$1 AND revision=$2 RETURNING revision', [playerId, input.base_revision]);
    if (!revised.rowCount) { await client.query('ROLLBACK'); return failure('stale_revision', 'Server revision changed', 409, publicSave(before)); }
    let state = structuredClone(before.state);
    if (input.snapshot) state = mergeClientSnapshot(state, input.snapshot);
    const count = await client.query("SELECT commands,result FROM sync_log WHERE player_id=$1 AND created_at >= now() - interval '1 minute'", [playerId]);
    let recentPulls = 0, recentEnhances = 0;
    for (const row of count.rows) for (const [index, command] of (row.commands as Command[]).entries()) {
      if (command.type === 'pull') recentPulls++;
      if (command.type === 'gear_enhance' || command.type === 'rune_enhance') {
        const result = (row.result as { result?: { attempts?: number } }[])[index]?.result;
        recentEnhances += result?.attempts ?? 1;
      }
    }
    const context = { now, lastServerMs: before.lastServerMs, lastStageMs: before.lastStageMs, recentPulls, recentEnhances };
    const results: SyncResponse['results'] = [];
    for (const command of input.commands) results.push(commandResultSchema.parse({ type: command.type, result: runCommand(state, command, context) }));
    state = parseState(state);
    await persist(client, playerId, input.idempotency_key, before.state, state, now, input.commands.some(command => command.type === 'stage_claim'));
    const response: SyncResponse = { revision: Number(revised.rows[0].revision), state: publicState(state), wallet: walletOf(state), items: itemsOf(state), server_time_ms: now, results };
    await client.query('INSERT INTO idempotency(player_id,key,request_hash,response) VALUES ($1,$2,$3,$4)', [playerId, input.idempotency_key, hash, JSON.stringify(response)]);
    await client.query('INSERT INTO sync_log(player_id,revision,client_id,commands,result) VALUES ($1,$2,$3,$4,$5)', [playerId, response.revision, input.client_id, JSON.stringify(input.commands), JSON.stringify(results)]);
    await client.query('COMMIT'); return json(response);
  } catch (error) {
    await client.query('ROLLBACK');
    if (error instanceof CommandError) {
      if (error.code === 'invalid_claim') await client.query('INSERT INTO sync_log(player_id,revision,client_id,commands,result,flagged) VALUES ($1,$2,$3,$4,$5,true)', [playerId, input.base_revision, input.client_id, JSON.stringify(input.commands), JSON.stringify({ error: error.message })]);
      return failure(error.code, error.message, error.code === 'rate_limited' ? 429 : error.code === 'insufficient_funds' ? 402 : 422);
    }
    throw error;
  }
}
const shortcuts: Record<string, Command['type']> = { '/gacha/pull': 'pull', '/gear/enhance': 'gear_enhance', '/rune/enhance': 'rune_enhance', '/stage/claim': 'stage_claim', '/offline/claim': 'offline_claim' };
async function handle(request: Request, env: Env): Promise<Response> {
  const now = Date.now(), path = new URL(request.url).pathname;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (path === '/time' && request.method === 'GET') return json({ server_time_ms: now });
  if (!env.DATABASE_URL || !env.GUEST_TOKEN_SECRET) return failure('internal_error', 'Worker environment incomplete', 500);
  const bearer = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  const playerId = bearer ? await verifyToken(bearer, env.GUEST_TOKEN_SECRET) : null;
  let userId: string | undefined;
  if (path === '/auth/link' && request.method === 'POST') {
    const { jwt } = linkRequestSchema.parse(await request.json());
    try { userId = await authUser(jwt, env); } catch { return failure('unauthorized', 'Invalid auth JWT', 401); }
  }
  let input: SyncRequest | undefined;
  if (request.method === 'POST' && (path === '/sync' || path in shortcuts)) {
    if (!playerId) return failure('unauthorized', 'Guest token required', 401);
    const body = await request.json();
    const raw = path === '/sync' ? body : { ...(body as Record<string, unknown>), commands: [commandSchema.parse({ type: shortcuts[path], ...Object.fromEntries(Object.entries(body as Record<string, unknown>).filter(([key]) => !['base_revision', 'idempotency_key', 'client_id'].includes(key))) })] };
    const key = request.headers.get('Idempotency-Key');
    if (key) (raw as Record<string, unknown>).idempotency_key = key;
    if (path !== '/sync') {
      const value = raw as Record<string, unknown>;
      for (const field of ['ticket', 'gear_id', 'rune_id', 'target', 'stage', 'clears', 'gold', 'xp']) delete value[field];
    }
    input = syncRequestSchema.parse(raw);
  }
  neonConfig.webSocketConstructor = WebSocket;
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  const client = await pool.connect();
  try {
    if (path === '/auth/guest' && request.method === 'POST') {
      await client.query('BEGIN');
      try {
        const { playerId, state } = await createPlayer(client, now);
        await client.query('COMMIT');
        return json({ player_id: playerId, token: await signToken(playerId, env.GUEST_TOKEN_SECRET), revision: 0, state: publicState(state), wallet: walletOf(state), items: itemsOf(state), server_time_ms: now }, 201);
      } catch (error) { await client.query('ROLLBACK'); throw error; }
    }
    if (path === '/auth/link' && request.method === 'POST' && userId) {
      await client.query('BEGIN');
      try {
        const existing = await client.query('SELECT id FROM players WHERE auth_user_id=$1 FOR UPDATE', [userId]);
        let linkedId = existing.rows[0]?.id as string | undefined;
        if (!linkedId && playerId) {
          const guest = await client.query('SELECT auth_user_id FROM players WHERE id=$1 FOR UPDATE', [playerId]);
          if (guest.rowCount && !guest.rows[0].auth_user_id) { await client.query('UPDATE players SET auth_user_id=$2 WHERE id=$1', [playerId, userId]); linkedId = playerId; }
        }
        if (!linkedId) { linkedId = (await createPlayer(client, now)).playerId; await client.query('UPDATE players SET auth_user_id=$2 WHERE id=$1', [linkedId, userId]); }
        await client.query('COMMIT');
        const { lastServerMs: _lastServerMs, lastStageMs: _lastStageMs, ...save } = await current(client, linkedId, now);
        void _lastServerMs; void _lastStageMs; return json({ player_id: linkedId, token: await signToken(linkedId, env.GUEST_TOKEN_SECRET), ...publicSave(save) });
      } catch (error) { await client.query('ROLLBACK'); throw error; }
    }
    if (!playerId) return failure('unauthorized', 'Guest token required', 401);
    if (path === '/me' && request.method === 'GET') {
      const result = await client.query('SELECT id,auth_user_id,created_at FROM players WHERE id=$1', [playerId]);
      if (!result.rowCount) return failure('not_found', 'Player not found', 404);
      return json({ player_id: result.rows[0].id, auth_user_id: result.rows[0].auth_user_id, created_at: new Date(result.rows[0].created_at).toISOString() });
    }
    if (path === '/save' && request.method === 'GET') { const { lastServerMs: _lastServerMs, lastStageMs: _lastStageMs, ...save } = await current(client, playerId, now); void _lastServerMs; void _lastStageMs; return json(publicSave(save)); }
    if (input && playerId) return await sync(client, playerId, input, now);
    return failure('not_found', 'Endpoint not found', 404);
  } finally { client.release(); await pool.end(); }
}
export default { async fetch(request: Request, env: Env): Promise<Response> {
  const headers = cors(request, env);
  try { const response = await handle(request, env); for (const [key, value] of Object.entries(headers)) response.headers.set(key, value); return response; }
  catch (error) {
    const response = error instanceof z.ZodError ? failure('invalid_request', error.message, 400) : failure('internal_error', 'Server error', 500);
    if (!(error instanceof z.ZodError)) console.error('Worker request failed', error instanceof Error ? error.message : 'unknown');
    for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
    return response;
  }
} };
