import { expect, it } from 'vitest';
import oldSave from './fixtures/save-v2-pre-quests.json';
import { decodeSave, encodeSave } from '../src/core/save';
import { ManagementAuthority } from '../src/management/authority';

it('defaults a pre-sort save to formation and persists the selected order through management', () => {
  const loaded = decodeSave(oldSave);
  expect(loaded.state.heroSort).toBe('formation');
  const authority = new ManagementAuthority(loaded.state);
  const reply = authority.execute({ clientId: 'heroes', requestId: 'sort', expectedRevision: 0,
    action: { type: 'sortHeroes', sort: 'level' } });
  expect(reply.accepted).toBe(true);
  expect(reply.snapshot.heroSort).toBe('level');
  expect(decodeSave(encodeSave({ ...loaded, state: authority.getState() })).state.heroSort).toBe('level');
  const previous = encodeSave(loaded);
  delete previous.state.heroSort;
  previous.state.balance = '1.10.0';
  expect(decodeSave(previous).state.heroSort).toBe('formation');
});
