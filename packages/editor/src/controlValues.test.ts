import type {ControlDescriptor} from '@typerionlabs/runtime';
import {expect, test} from 'vitest';

import {applyControlValue} from '#/controlValues.ts';

/*
 * Tests.
 */

test("a change crosses in its own form, which the control takes in the descriptor's", () => {
  const play: ControlDescriptor = {kind: 'play', id: 0, label: undefined, isPlaying: false};
  const picks: ControlDescriptor = {
    kind: 'multiselect',
    id: 1,
    label: undefined,
    options: [
      {value: 'a', label: 'A', icon: undefined},
      {value: 'b', label: 'B', icon: undefined}
    ],
    value: []
  };

  expect(applyControlValue(play, {isPlaying: true, seconds: 0})).toMatchObject({isPlaying: true});
  expect(applyControlValue(picks, ['b'])).toMatchObject({value: ['b']});
  expect(applyControlValue(play, 3)).toBe(play);
});
