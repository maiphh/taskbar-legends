import { afterAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { neonConfig, Pool } from '@neondatabase/serverless';
import WebSocket from 'ws';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { ONLINE } from '../src/config';
import type { GuestResponse, SyncResponse } from '../../src/online/protocol';

const root = resolve(import.meta.dirname, '..');
const vars = await readFile(resolve(root, '.dev.vars'), 'utf8').catch(() => '');
const settings = Object.fromEntries(vars.split(/\r?\n/).filter(line => line && !line.startsWith('#')).map(line => { const index = line.indexOf('='); return [line.slice(0, index), line.slice(index + 1).replace(/^['"]|['"]$/g, '')]; }));
const databaseUrl = settings.DATABASE_URL;
if (!databaseUrl) console.log('Integration skipped: worker/.dev.vars has no DATABASE_URL');
const base = 'http://127.0.0.1:8788';
let child: ChildProcess | undefined;
let pool: Pool | undefined;
let playerId: string | undefined;
afterAll(async () => {
  child?.kill('SIGTERM');
  if (pool && playerId) await pool.query('DELETE FROM players WHERE id=$1', [playerId]);
  await pool?.end();
});
async function post(path: string, body: unknown, token?: string, key?: string) {
  const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(key ? { 'Idempotency-Key': key } : {}) }, body: JSON.stringify(body) });
  const text = await response.text();
  let parsed: unknown; try { parsed = JSON.parse(text); } catch { throw new Error(`${path}: HTTP ${response.status}: ${text.slice(0, 200)}`); }
  return { status: response.status, body: parsed };
}
describe('Neon Worker integration', () => {
  it.skipIf(!databaseUrl)('creates, syncs, retries, enhances, and resolves a second device conflict', async () => {
    const migrated = spawnSync('npm', ['run', 'migrate'], { cwd: root, encoding: 'utf8', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
    expect(migrated.status, migrated.stderr?.replace(databaseUrl!, '[redacted]')).toBe(0);
    neonConfig.webSocketConstructor = WebSocket;
    pool = new Pool({ connectionString: databaseUrl });
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey); jwk.kid = 'local-test';
    child = spawn(resolve(root, 'node_modules/.bin/wrangler'), ['dev', '--local', '--port', '8788', '--var', `NEON_AUTH_JWKS_JSON:${JSON.stringify({ keys: [jwk] })}`], { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: 'ignore' });
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(`${base}/time`)).ok) { ready = true; break; } } catch { /* starting */ }
      await delay(250);
    }
    expect(ready).toBe(true);
    const guest = await post('/auth/guest', {});
    expect(guest.status).toBe(201);
    const account = guest.body as GuestResponse; playerId = account.player_id;
    const token = account.token;
    const jwt = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'local-test' }).setSubject(`integration-${account.player_id}`).setIssuedAt().setExpirationTime('1h').sign(privateKey);
    const firstLink = await post('/auth/link', { jwt }, token);
    expect(firstLink.status).toBe(200);
    expect((firstLink.body as GuestResponse).player_id).toBe(playerId);
    const secondLink = await post('/auth/link', { jwt });
    expect(secondLink.status).toBe(200);
    expect((secondLink.body as GuestResponse).player_id).toBe(playerId);
    const secondToken = (secondLink.body as GuestResponse).token;
    const savedResponse = await fetch(`${base}/save`, { headers: { Authorization: `Bearer ${token}` } });
    expect(savedResponse.status).toBe(200);
    const initial = await savedResponse.json() as GuestResponse;
    expect(initial.revision).toBe(0);
    await delay((ONLINE.minStageSeconds(1) + 1) * 1000);
    const stage = await post('/sync', { base_revision: 0, idempotency_key: crypto.randomUUID(), client_id: 'device-a', snapshot: initial.state,
      commands: [{ type: 'stage_claim', stage: 1, clears: 1, gold: 0, xp: 0 }] }, token);
    expect(stage.status, JSON.stringify(stage.body)).toBe(200);
    let current = stage.body as SyncResponse;
    expect(current.state.highestCleared).toBe(1);
    const key = crypto.randomUUID();
    const pullRequest = { base_revision: current.revision, idempotency_key: key, client_id: 'device-a', ticket: 'normal' };
    const pulled = await post('/gacha/pull', pullRequest, token, key);
    expect(pulled.status, JSON.stringify(pulled.body)).toBe(200);
    const retried = await post('/gacha/pull', pullRequest, token, key);
    expect(retried).toEqual(pulled);
    current = pulled.body as SyncResponse;
    expect(current.wallet.tickets).toBe(account.wallet.tickets - 1);
    await delay(ONLINE.minStageSeconds(1) * 2 * 1000 + 250);
    const repeated = await post('/stage/claim', { base_revision: current.revision, idempotency_key: crypto.randomUUID(), client_id: 'device-a', stage: 1, clears: 2, gold: 0, xp: 0 }, token);
    expect(repeated.status, JSON.stringify(repeated.body)).toBe(200);
    current = repeated.body as SyncResponse;
    const gear = current.items.gear[0]!;
    const enhanced = await post('/gear/enhance', { base_revision: current.revision, idempotency_key: crypto.randomUUID(), client_id: 'device-a', gear_id: gear.id }, token);
    expect(enhanced.status, JSON.stringify(enhanced.body)).toBe(200);
    current = enhanced.body as SyncResponse;
    const oldDevice = await post('/sync', { base_revision: 0, idempotency_key: crypto.randomUUID(), client_id: 'device-b', snapshot: initial.state, commands: [] }, secondToken);
    expect(oldDevice.status).toBe(409);
    expect((oldDevice.body as { error: string }).error).toBe('stale_revision');
    const resolved = await post('/sync', { base_revision: current.revision, idempotency_key: crypto.randomUUID(), client_id: 'device-b', commands: [] }, secondToken);
    expect(resolved.status, JSON.stringify(resolved.body)).toBe(200);
    expect((resolved.body as SyncResponse).revision).toBe(current.revision + 1);
    const ledger = await pool.query('SELECT currency, delta FROM wallet_ledger WHERE player_id=$1', [playerId]);
    expect(ledger.rows.filter(row => row.currency === 'tickets' && Number(row.delta) < 0)).toHaveLength(1);
    const materials = await pool.query("SELECT currency,balance FROM wallets WHERE player_id=$1 AND (currency LIKE 'ration_%' OR currency='tomes')", [playerId]);
    expect(materials.rows.map(row => row.currency).sort()).toEqual(['ration_basic', 'ration_fine', 'ration_rich', 'tomes']);
    const retired = await pool.query("SELECT count(*)::int AS n FROM wallets WHERE currency LIKE 'acolyte%'");
    expect(retired.rows[0].n).toBe(0);
    expect(materials.rows.every(row => Number(row.balance) >= 0)).toBe(true);
  }, 180_000);
});
