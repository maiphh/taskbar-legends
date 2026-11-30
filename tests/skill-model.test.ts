import { expect, it } from 'vitest';
import { skillEffects } from '../src/management/skill-model';

it('previews both parts of Blood Strike and the selected rank of Iron Wall', () => {
  expect(skillEffects('fw', 0)).toEqual([
    { label: 'Hit · ATK', before: '120%', after: '132%' },
    { label: 'Heal · max HP', before: '8%', after: '8.8%' },
  ]);
  expect(skillEffects('mk2', 2)).toEqual([{ label: 'Shield · max HP', before: '30%', after: '32.5%' }]);
  expect(skillEffects('ew3', 4)).toEqual([
    { label: 'Enemy ATK reduction', before: '28%', after: null },
    { label: 'Enemy DEF reduction', before: '56%', after: null },
  ]);
});
