import { errorResponseSchema, guestResponseSchema, meResponseSchema, saveResponseSchema, syncResponseSchema, timeResponseSchema } from './protocol';
import type { ErrorResponse, GuestResponse, LinkResponse, MeResponse, SaveResponse, SyncRequest, SyncResponse, TimeResponse } from './protocol';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorResponse['error'] | 'network' | 'timeout';
  readonly server?: SaveResponse;
  constructor(status: number, code: ApiError['code'], message: string, server?: SaveResponse) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.server = server;
  }
}

export class NeedsConnectionError extends Error {
  constructor(message = 'Needs connection') { super(message); this.name = 'NeedsConnectionError'; }
}

export interface ApiClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Total attempts for one mutating call, including the first. Retries reuse the same body and idempotency key. */
  attempts?: number;
  token?: () => string | null;
  sleep?: (ms: number) => Promise<void>;
}

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);

export class ApiClient {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly attempts: number;
  private readonly sleep: (ms: number) => Promise<void>;
  constructor(private readonly options: ApiClientOptions) {
    // A bare `fetch` reference throws "Illegal invocation" in the browser.
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 12_000;
    this.attempts = Math.max(1, options.attempts ?? 3);
    this.sleep = options.sleep ?? (ms => new Promise(resolve => { setTimeout(resolve, ms); }));
  }
  get baseUrl(): string { return this.options.baseUrl.replace(/\/$/, ''); }

  guest(idempotencyKey: string): Promise<GuestResponse> { return this.send('/auth/guest', { method: 'POST', body: {}, idempotencyKey, schema: guestResponseSchema, retry: false }); }
  link(jwt: string, idempotencyKey: string): Promise<LinkResponse> { return this.send('/auth/link', { method: 'POST', body: { jwt }, idempotencyKey, schema: guestResponseSchema, retry: false }); }
  me(): Promise<MeResponse> { return this.send('/me', { method: 'GET', schema: meResponseSchema, auth: true }); }
  time(): Promise<TimeResponse> { return this.send('/time', { method: 'GET', schema: timeResponseSchema, auth: false }); }
  save(): Promise<SaveResponse> { return this.send('/save', { method: 'GET', schema: saveResponseSchema, auth: true }); }
  sync(body: SyncRequest, options?: { keepalive?: boolean }): Promise<SyncResponse> {
    return this.send('/sync', { method: 'POST', body, idempotencyKey: body.idempotency_key, schema: syncResponseSchema, auth: true, retry: true, keepalive: options?.keepalive });
  }

  private async send<T>(path: string, request: { method: 'GET' | 'POST'; body?: unknown; idempotencyKey?: string; schema: { parse(value: unknown): T }; auth?: boolean; retry?: boolean; keepalive?: boolean }): Promise<T> {
    const attempts = request.retry === false ? 1 : this.attempts;
    let last: unknown;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try { return await this.once(path, request); }
      catch (error) {
        last = error;
        const retry = request.retry !== false && attempt < attempts && (error instanceof ApiError ? error.code === 'network' || error.code === 'timeout' || RETRYABLE.has(error.status) : true);
        if (!retry) throw error;
        await this.sleep(150 * attempt);
      }
    }
    throw last;
  }

  private async once<T>(path: string, request: { method: 'GET' | 'POST'; body?: unknown; idempotencyKey?: string; schema: { parse(value: unknown): T }; auth?: boolean; keepalive?: boolean }): Promise<T> {
    const headers = new Headers({ Accept: 'application/json' });
    if (request.auth !== false) {
      const token = this.options.token?.();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    }
    let body: string | undefined;
    if (request.body !== undefined) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(request.body);
    }
    if (request.idempotencyKey) headers.set('Idempotency-Key', request.idempotencyKey);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, { method: request.method, headers, body, signal: controller.signal, keepalive: request.keepalive });
      const text = await response.text();
      const parsed = text ? JSON.parse(text) as unknown : null;
      if (!response.ok) {
        const error = errorResponseSchema.safeParse(parsed);
        throw new ApiError(response.status, error.success ? error.data.error : 'network', error.success ? error.data.message : `Request failed (${response.status})`, error.success ? error.data.server : undefined);
      }
      return request.schema.parse(parsed);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof DOMException && error.name === 'AbortError') throw new ApiError(0, 'timeout', 'Request timed out');
      throw new ApiError(0, 'network', error instanceof Error ? error.message : 'Network unavailable');
    } finally { clearTimeout(timer); }
  }
}
