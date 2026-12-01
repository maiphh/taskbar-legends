import { expect, it } from 'vitest';
import oldSave from './fixtures/save-v2-pre-quests.json';
import { decodeSave, encodeSave } from '../src/core/save';
import { ManagementAuthority } from '../src/management/authority';

it('loads saves with and without the retired hero sort setting and no longer accepts a sort command', () => {
  const loaded = decodeSave(oldSave);
  expect('heroSort' in loaded.state).toBe(false);
  const withSort = encodeSave(loaded) as { state: Record<string, unknown> };
  withSort.state.heroSort = 'level';
  withSort.state.balance = '1.11.0';
  const migrated = decodeSave(withSort);
  expect('heroSort' in migrated.state).toBe(false);
  expect(migrated.state.roster).toEqual(loaded.state.roster);
  expect('heroSort' in encodeSave(migrated).state).toBe(false);
  const authority = new ManagementAuthority(loaded.state);
  const reply = authority.execute({ clientId: 'heroes', requestId: 'sort', expectedRevision: 0,
    action: { type: 'sortHeroes', sort: 'level' } });
  expect(reply.accepted).toBe(false);
});
