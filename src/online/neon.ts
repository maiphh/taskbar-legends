export interface NeonSession { jwt: string; email: string | null; userId: string | null }

function text(value: unknown): string | null { return typeof value === 'string' && value.trim() ? value : null; }
function record(value: unknown): Record<string, unknown> | null { return typeof value === 'object' && value !== null ? value as Record<string, unknown> : null; }

export function emailFromJwt(jwt: string): string | null {
  try {
    const part = jwt.split('.')[1];
    if (!part) return null;
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as unknown;
    return text(record(json)?.email);
  } catch { return null; }
}

/** Accepts Better Auth and Neon Auth JSON shapes (`token`, `session.access_token`, `data.session`). */
export function readNeonSession(value: unknown): NeonSession | null {
  const root = record(value);
  if (!root) return null;
  const data = record(root.data) ?? root;
  const session = record(data.session);
  const user = record(data.user);
  const jwt = text(session?.access_token) ?? text(session?.token) ?? text(data.token) ?? text(root.token);
  if (!jwt) return null;
  return { jwt, email: text(user?.email) ?? emailFromJwt(jwt), userId: text(user?.id) ?? text(session?.userId) };
}

export function readSocialUrl(value: unknown): string | null {
  const root = record(value);
  if (!root) return null;
  const data = record(root.data) ?? root;
  return text(data.url) ?? text(root.url);
}

export interface NeonAuthClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class NeonAuthClient {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  constructor(private readonly options: NeonAuthClientOptions) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 12_000;
  }
  private get base(): string { return this.options.baseUrl.replace(/\/$/, ''); }

  signUp(email: string, password: string): Promise<NeonSession> {
    const name = email.split('@')[0] || 'Player';
    return this.post('/sign-up/email', { email, password, name });
  }
  signIn(email: string, password: string): Promise<NeonSession> { return this.post('/sign-in/email', { email, password }); }
  /** Returns the provider redirect when the session is not issued in the response body. */
  async signInSocial(provider: 'google', callbackURL: string): Promise<{ session: NeonSession | null; url: string | null }> {
    const value = await this.request('/sign-in/social', { provider, callbackURL });
    return { session: readNeonSession(value), url: readSocialUrl(value) };
  }
  /** JWT plugin (`GET /token`) then the session endpoint. */
  async jwt(): Promise<NeonSession> {
    const token = await this.request('/token', undefined, 'GET').catch(() => null);
    const direct = token ? readNeonSession(token) ?? (text(record(token)?.token) ? { jwt: text(record(token)?.token)!, email: emailFromJwt(text(record(token)?.token)!), userId: null } : null) : null;
    if (direct) return direct;
    const session = readNeonSession(await this.request('/get-session', undefined, 'GET'));
    if (!session) throw new Error('Neon Auth did not return a session token.');
    return session;
  }

  private async post(path: string, body: unknown): Promise<NeonSession> {
    const session = readNeonSession(await this.request(path, body));
    if (!session) throw new Error('Neon Auth did not return a session.');
    return session;
  }
  private async request(path: string, body?: unknown, method: 'GET' | 'POST' = 'POST'): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.base}${path}`, {
        method, credentials: 'include', signal: controller.signal, headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const textBody = await response.text();
      const parsed = textBody ? JSON.parse(textBody) as unknown : null;
      if (!response.ok) {
        const message = text(record(parsed)?.message) ?? text(record(record(parsed)?.error)?.message) ?? `Auth failed (${response.status})`;
        throw new Error(message);
      }
      return parsed;
    } finally { clearTimeout(timer); }
  }
}
