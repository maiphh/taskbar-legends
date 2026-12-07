import process from 'node:process';
import { URL } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [reportPath] = process.argv.slice(2);
if (!reportPath) throw new Error('usage: node scripts/assert-sim-config-hash.mjs <sim-report.json>');
const expected = createHash('sha256').update(readFileSync(new URL('../src/design-config.json', import.meta.url))).digest('hex');
const { configSha256 } = JSON.parse(readFileSync(reportPath, 'utf8'));
if (configSha256 !== expected) {
  throw new Error(`${reportPath} was produced from config ${configSha256}, but src/design-config.json hashes to ${expected}`);
}
