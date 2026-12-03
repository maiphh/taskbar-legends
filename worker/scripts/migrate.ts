import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { neonConfig, Pool } from '@neondatabase/serverless';
import WebSocket from 'ws';

neonConfig.webSocketConstructor = WebSocket;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vars = await readFile(resolve(root, '.dev.vars'), 'utf8').catch(() => '');
const fromFile = Object.fromEntries(vars.split(/\r?\n/).filter(line => line && !line.startsWith('#')).map(line => { const at = line.indexOf('='); return [line.slice(0, at), line.slice(at + 1).replace(/^['"]|['"]$/g, '')]; }));
const url = process.env.DATABASE_URL ?? fromFile.DATABASE_URL;
if (!url) { console.error('DATABASE_URL absent; migration skipped'); process.exit(1); }
const pool = new Pool({ connectionString: url });
const client = await pool.connect();
try {
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const name of (await readdir(resolve(root, 'migrations'))).filter(name => /^\d+_.*\.sql$/.test(name)).sort()) {
    await client.query('BEGIN');
    try {
      const existing = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
      if (!existing.rowCount) {
        await client.query(await readFile(resolve(root, 'migrations', name), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        console.log(`Applied ${name}`);
      } else console.log(`Already applied ${name}`);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
  }
} finally { client.release(); await pool.end(); }
