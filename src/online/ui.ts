import { UNCONFIGURED_DETAIL } from './config';
import { formatSynced, guestLabel } from './status';
import type { ConflictView, OnlineStatus } from './status';

const esc = (value: string): string => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);

function btn(id: string, label: string, attrs = '', primary = false): string {
  return `<button type="button" class="px-btn${primary ? ' px-primary' : ''}" data-control="${esc(id)}" ${attrs}><span class="px-btn-label">${esc(label)}</span></button>`;
}

export function syncIndicatorHtml(status: OnlineStatus): string {
  return `<span class="online-sync" data-sync data-phase="${esc(status.phase)}" role="status" title="${esc(status.label)}">${esc(status.label)}</span>`;
}

export function connectionNoteHtml(message: string | null): string {
  return message ? `<p class="online-connection" role="status">${esc(message)}</p>` : '';
}

export function homeChipHtml(status: OnlineStatus): string {
  return `<p class="online-home-chip">${syncIndicatorHtml(status)}<span>${esc(guestLabel(status.playerId, status.email))}</span></p>`;
}

export function accountSectionHtml(status: OnlineStatus, options: { advanced: boolean; apiValue: string } ): string {
  const who = guestLabel(status.playerId, status.email);
  const detail = status.phase === 'unconfigured' ? UNCONFIGURED_DETAIL : status.phase === 'conflict' ? 'Resolve the progress conflict before continuing.' : '';
  const auth = status.configured ? `${btn('account-create', 'Create account', 'data-online="open-login" data-mode="sign-up"', true)}${btn('account-signin', 'Sign in', 'data-online="open-login" data-mode="sign-in"')}${btn('account-google', 'Continue with Google', 'data-online="google"')}` : '';
  const session = status.email ? btn('account-signout', 'Sign out', 'data-online="sign-out"') : '';
  const conflict = status.phase === 'conflict' ? btn('account-conflict', 'Review conflict', 'data-online="show-conflict"', true) : '';
  const advanced = options.advanced ? `<div class="online-advanced"><label>API URL<input data-online-api type="url" autocomplete="off" value="${esc(options.apiValue)}" aria-label="API URL"></label>${btn('account-save-api', 'Save server', 'data-online="save-api"')}<p class="px-muted">Blank clears the override and uses the build URL.</p></div>` : '';
  return `<section class="px-setting-group online-account" aria-label="Account"><h3>Account</h3><p data-account-status>${esc(who)}</p>${detail ? `<p class="online-detail">${esc(detail)}</p>` : ''}<div class="px-row">${auth}${session}${conflict}</div><p>Last synced: ${esc(formatSynced(status.lastSyncedAt))}</p><div class="px-row">${btn('account-sync', 'Sync now', 'data-online="sync"', true)}${btn('account-advanced', options.advanced ? 'Hide advanced' : 'Advanced', 'data-online="toggle-advanced"')}</div>${advanced}</section>`;
}

export function conflictDialogHtml(view: ConflictView): string {
  const card = (title: string, entry: ConflictView['device']): string => `<article class="gear-panel online-card"><h3>${esc(title)}</h3><dl><div><dt>Revision</dt><dd>${entry.revision}</dd></div><div><dt>Highest stage</dt><dd>${entry.highestStage}</dd></div><div><dt>Party power</dt><dd>${entry.partyPower}</dd></div><div><dt>Last updated</dt><dd>${esc(formatSynced(entry.updatedAt))}</dd></div><div><dt>Device</dt><dd>${esc(entry.device)}</dd></div></dl></article>`;
  return `<div class="online-shade"><section class="gear-panel online-conflict" role="dialog" aria-modal="true" aria-label="Progress conflict" tabindex="-1"><h2>Progress conflict</h2><p>This device and the cloud saved different progress.</p><div class="online-cards">${card('This device', view.device)}${card('Cloud', view.cloud)}</div><footer class="px-row">${btn('keep-device', 'Keep this device', 'data-online="resolve" data-choice="device"', true)}${btn('keep-cloud', 'Keep cloud', 'data-online="resolve" data-choice="cloud"')}</footer></section></div>`;
}

export function loginDialogHtml(draft: { mode: 'sign-in' | 'sign-up'; email: string; password: string; error: string; googlePending: boolean }): string {
  const creating = draft.mode === 'sign-up';
  const title = creating ? 'Create account' : 'Sign in';
  const google = draft.googlePending ? `<p class="online-detail">Continue in the browser, then finish here.</p>${btn('google-finish', 'Finish Google sign-in', 'data-online="google-finish"', true)}` : btn('login-google', 'Continue with Google', 'data-online="google"');
  return `<div class="online-shade"><section class="gear-panel online-login" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1"><h2>${esc(title)}</h2>${draft.error ? `<p class="online-detail" role="alert">${esc(draft.error)}</p>` : ''}<form><label>Email<input data-online-email type="email" autocomplete="username" value="${esc(draft.email)}" required></label><label>Password<input data-online-password type="password" autocomplete="${creating ? 'new-password' : 'current-password'}" value="${esc(draft.password)}" required></label><div class="px-row">${btn('login-submit', title, 'data-online="submit"', true)}${btn('login-close', 'Close', 'data-online="close-login"')}</div></form>${google}</section></div>`;
}
