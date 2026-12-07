import { createState } from '../../src/core/game';
import { parseState, type GameState } from '../../src/core/model';
import { mergeClientSnapshot, itemsOf, walletOf, walletKeys, materialKeys, currencyBalance } from '../../src/online/state';
import { commandResultSchema, type ErrorCode, type SyncRequest, type SyncResponse } from '../../src/online/protocol';
import { CommandError, runCommand } from './commands';
/** Transactional in-memory repository used for deterministic command tests. */
export class MemoryAccount {
  state: GameState;
  revision = 0;
  ledger: { currency: string; delta: number }[] = [];
  private prior = new Map<string, { body: string; response: SyncResponse }>();
  constructor(seed = 1, public lastServerMs = 0, public lastStageMs = 0) { this.state = createState(seed); }
  sync(request: SyncRequest, now: number): SyncResponse | { error: ErrorCode; server?: GameState } {
    const body = JSON.stringify(request), prior = this.prior.get(request.idempotency_key);
    if (prior) return prior.body === body ? structuredClone(prior.response) : { error: 'idempotency_mismatch' };
    if (request.base_revision !== this.revision) return { error: 'stale_revision', server: structuredClone(this.state) };
    let next = structuredClone(this.state);
    try {
      if (request.snapshot) next = mergeClientSnapshot(next, request.snapshot);
      const context = { now, lastServerMs: this.lastServerMs, lastStageMs: this.lastStageMs, recentPulls: 0, recentEnhances: 0 };
      const results = request.commands.map(command => commandResultSchema.parse({ type: command.type, result: runCommand(next, command, context) }));
      next = parseState(next);
      const deltas = [...walletKeys, ...materialKeys].map(currency => ({ currency, delta: currencyBalance(next, currency) - currencyBalance(this.state, currency) })).filter(entry => entry.delta);
      if (deltas.some(entry => currencyBalance(this.state, entry.currency) + entry.delta < 0)) throw new CommandError('insufficient_funds', 'Negative wallet');
      this.ledger.push(...deltas); this.state = next; this.revision++; this.lastServerMs = now;
      if (request.commands.some(command => command.type === 'stage_claim')) this.lastStageMs = now;
      const response = { revision: this.revision, state: structuredClone(next), wallet: walletOf(next), items: itemsOf(next), server_time_ms: now, results };
      this.prior.set(request.idempotency_key, { body, response: structuredClone(response) });
      return response;
    } catch (error) { return { error: error instanceof CommandError ? error.code : 'invalid_request' }; }
  }
}
