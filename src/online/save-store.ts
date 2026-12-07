import type { SaveData } from '../core/save';
import type { SaveStore, TextStorage } from '../core/save-store';
import type { SyncEngine } from './sync-engine';

/** Online cache. Writes are synchronous inside save(), so a pagehide flush still lands before the sync request. */
export class OnlineSaveStore implements SaveStore {
  private failed: string | null = null;
  private writesBlocked = false;
  private readonly failedKey: string;
  constructor(private readonly engine: SyncEngine, private readonly storage: TextStorage, private readonly key: string) {
    this.failedKey = `${key}:failed`;
  }
  load(): Promise<SaveData | null> {
    return Promise.resolve().then(() => {
      const quarantined = this.storage.getItem(this.failedKey);
      if (quarantined !== null) {
        this.failed = quarantined;
        this.writesBlocked = true;
        throw new Error('A failed save is quarantined; export or discard it before continuing.');
      }
      this.writesBlocked = false;
      return this.engine.loadSave();
    });
  }
  save(data: SaveData): Promise<void> {
    try {
      if (!this.engine.enabled) return Promise.reject(new Error('Server not configured'));
      if (this.writesBlocked || this.failed !== null || this.storage.getItem(this.failedKey) !== null) return Promise.reject(new Error('Save blocked while a failed save is quarantined.'));
      this.engine.noteLocal(data);
      return Promise.resolve();
    } catch (error) {
      try {
        this.failed = JSON.stringify(data);
        this.writesBlocked = true;
        this.storage.setItem(this.failedKey, this.failed);
      } catch { /* the block stands even when the quarantine copy cannot be stored */ }
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }
  clear(): Promise<void> {
    this.engine.discardCache();
    return Promise.resolve();
  }
  failedRaw(): string | null {
    if (this.failed !== null) return this.failed;
    try {
      const backup = this.storage.getItem(this.failedKey);
      if (backup !== null) return backup;
    } catch { /* fall through to the live cache */ }
    return this.storage.getItem(this.key);
  }
  discardFailed(): Promise<void> {
    try {
      this.storage.removeItem(this.failedKey);
      this.failed = null;
      this.writesBlocked = false;
      this.engine.discardCache();
      return Promise.resolve();
    } catch (error) { return Promise.reject(error instanceof Error ? error : new Error(String(error))); }
  }
}

/** Local-only when no API URL is configured. Online mode uses the separate cache and leaves the old save key untouched. */
export class RoutedSaveStore implements SaveStore {
  constructor(private readonly engine: SyncEngine, private readonly local: SaveStore, private readonly online: SaveStore) {}
  private current(): SaveStore { return this.engine.enabled ? this.online : this.local; }
  load(): Promise<SaveData | null> { return this.current().load(); }
  save(data: SaveData): Promise<void> { return this.current().save(data); }
  clear(): Promise<void> { return this.current().clear(); }
  failedRaw(): string | null { return this.current().failedRaw(); }
  discardFailed(): Promise<void> { return this.current().discardFailed(); }
}
