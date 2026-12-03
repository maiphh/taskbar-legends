import { UNCONFIGURED_DETAIL } from './config';

export type SyncPhase = 'unconfigured' | 'synced' | 'syncing' | 'pending' | 'offline' | 'conflict';

export interface ConflictCard {
  revision: number;
  highestStage: number;
  partyPower: number;
  updatedAt: number;
  device: string;
}

export interface ConflictView {
  device: ConflictCard;
  cloud: ConflictCard;
}

export interface OnlineStatus {
  phase: SyncPhase;
  label: string;
  detail: string | null;
  pending: number;
  lastSyncedAt: number | null;
  revision: number;
  apiUrl: string | null;
  playerId: string | null;
  email: string | null;
  authUserId: string | null;
  configured: boolean;
  reachable: boolean;
  needsConnection: boolean;
  conflict: ConflictView | null;
}

export function syncLabel(phase: SyncPhase, pending = 0): string {
  switch (phase) {
    case 'unconfigured': return 'Server not configured';
    case 'syncing': return 'Syncing';
    case 'offline': return 'Offline';
    case 'conflict': return 'Conflict';
    case 'pending': return `Pending ${pending}`;
    case 'synced': return 'Synced';
  }
}

export function unconfiguredStatus(): OnlineStatus {
  return {
    phase: 'unconfigured', label: syncLabel('unconfigured'), detail: UNCONFIGURED_DETAIL, pending: 0, lastSyncedAt: null, revision: 0, apiUrl: null,
    playerId: null, email: null, authUserId: null, configured: false, reachable: false, needsConnection: false, conflict: null,
  };
}

/** Pulls and enhances require a live session. Local-only mode is not blocked. */
export function connectionBlock(status: OnlineStatus): string | null {
  if (!status.configured) return null;
  if (status.phase === 'conflict') return 'Resolve the progress conflict before continuing.';
  if (!status.reachable || status.needsConnection) return 'Needs connection';
  return null;
}

export function guestLabel(playerId: string | null, email: string | null): string {
  if (email) return email;
  if (playerId) return `Guest #${playerId.replace(/-/g, '').slice(0, 8)}`;
  return 'Not signed in';
}

export function formatSynced(ms: number | null): string {
  if (!ms) return 'Not yet';
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? 'Not yet' : date.toLocaleString();
}
