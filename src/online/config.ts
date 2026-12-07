import type { TextStorage } from '../core/save-store';

/** Dev override edited from Settings > Account > Advanced. A stored value replaces the build URL. A stored empty string means unconfigured. Saving a blank field removes the key so the build URL is used again. */
export const API_URL_STORAGE_KEY = 'taskbar-legends:api-url';
/** Matches `NEON_AUTH_BASE_URL` in `worker/.dev.vars.example` when the build does not set `VITE_NEON_AUTH_URL`. */
export const DEFAULT_NEON_AUTH_URL = 'https://auth.example.invalid';
export const ONLINE_CACHE_SUFFIX = ':online';
/** Inside the 30–60s window from the sync design. */
export const SYNC_INTERVAL_MS = 45_000;
export const UNCONFIGURED_DETAIL = 'Server not configured - playing offline, progress saved on this device only';

export function resolveApiUrl(envUrl: string | undefined, storage: Pick<TextStorage, 'getItem'>): string | null {
  const override = storage.getItem(API_URL_STORAGE_KEY);
  const raw = override === null ? envUrl ?? '' : override;
  const trimmed = raw.trim();
  return trimmed || null;
}

export function resolveNeonAuthUrl(envUrl: string | undefined): string {
  const trimmed = envUrl?.trim();
  return trimmed || DEFAULT_NEON_AUTH_URL;
}

export function writeApiUrlOverride(storage: TextStorage, value: string): void {
  const trimmed = value.trim();
  if (!trimmed) storage.removeItem(API_URL_STORAGE_KEY);
  else storage.setItem(API_URL_STORAGE_KEY, trimmed);
}
