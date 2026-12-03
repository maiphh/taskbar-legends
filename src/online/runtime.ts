import type { ManagementAuthority, ManagementReply } from '../management/authority';
import type { SyncEngine } from './sync-engine';
import { onlineAccountActionSchema, serverCommandsFor } from './actions';
import type { OnlineAccountAction } from './actions';
import type { OnlineStatus } from './status';
import type { Command } from './protocol';

export interface OnlineAccountResult { ok: boolean; status: OnlineStatus; message?: string }

export async function runAccountAction(engine: SyncEngine, action: OnlineAccountAction, callbackURL: string): Promise<OnlineAccountResult> {
  try {
    if (action.type === 'sync') await engine.flush('manual');
    else if (action.type === 'sign-out') await engine.signOut();
    else if (action.type === 'sign-in') await engine.signIn(action.email, action.password);
    else if (action.type === 'sign-up') await engine.signUp(action.email, action.password);
    else if (action.type === 'google') {
      const url = await engine.signInGoogle(callbackURL);
      return { ok: true, status: engine.status(), ...(url ? { message: url } : { message: 'Signed in with Google.' }) };
    } else if (action.type === 'google-finish') await engine.completeGoogle();
    else if (action.type === 'resolve') await engine.resolve(action.choice);
    else await engine.setApiUrl(action.url);
    return { ok: true, status: engine.status() };
  } catch (error) {
    return { ok: false, status: engine.status(), message: error instanceof Error ? error.message : 'Account action failed.' };
  }
}

export function parseAccountAction(value: unknown): OnlineAccountAction {
  return onlineAccountActionSchema.parse(value);
}

/** Online pulls and enhances go to the server. Other actions stay on the local authority. */
export async function runManagementCommand(engine: SyncEngine, authority: ManagementAuthority, clientId: string, requestId: string, revision: number, action: unknown): Promise<ManagementReply> {
  const commands = serverCommandsFor(action);
  if (engine.enabled && commands) return runServerCommands(engine, authority, requestId, commands);
  return authority.execute({ clientId, requestId, expectedRevision: revision, action });
}

export async function runServerCommands(engine: SyncEngine, authority: ManagementAuthority, requestId: string, commands: Command[]): Promise<ManagementReply> {
  const snap = (): ManagementReply => {
    const snapshot = authority.snapshot();
    return { accepted: true, requestId, revision: snapshot.revision, snapshot };
  };
  const reason = engine.blockReason();
  if (reason) {
    const snapshot = authority.snapshot();
    return { accepted: false, requestId, revision: snapshot.revision, snapshot, reason };
  }
  try {
    await engine.perform(commands);
    return snap();
  } catch (error) {
    const snapshot = authority.snapshot();
    return { accepted: false, requestId, revision: snapshot.revision, snapshot, reason: error instanceof Error ? error.message : 'Needs connection' };
  }
}
