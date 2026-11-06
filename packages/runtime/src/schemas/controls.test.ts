import {describe, expect, test} from 'vite-plus/test';

import {checkIsControlValue, findUnheldControl} from '#/schemas/controls.ts';
import type {ControlDescriptor, ControlValue} from '#/schemas/controls.ts';

/*
 * Constants.
 */

const SLIDER: ControlDescriptor = {
  kind: 'slider',
  id: 0,
  label: undefined,
  min: 0,
  max: 10,
  step: undefined,
  value: 5,
  defaultValue: 5,
  unit: undefined,
  scale: 'linear',
  isReversed: false
};

const PICKS: ControlDescriptor = {
  kind: 'multiselect',
  id: 1,
  label: undefined,
  options: [
    {value: 'a', label: 'A', icon: undefined},
    {value: 'b', label: 'B', icon: undefined}
  ],
  value: []
};

const DATE: ControlDescriptor = {
  kind: 'date',
  id: 3,
  label: undefined,
  value: '2026-01-10',
  defaultValue: '2026-01-10',
  min: '2026-01-01',
  max: '2026-03-31'
};

const DATE_RANGE: ControlDescriptor = {
  kind: 'dateRange',
  id: 4,
  label: undefined,
  value: ['2026-01-10', '2026-01-12'],
  defaultValue: ['2026-01-10', '2026-01-12'],
  min: '2026-01-01',
  max: '2026-01-31'
};

const DATE_TIME: ControlDescriptor = {
  kind: 'datetime',
  id: 5,
  label: undefined,
  value: '2026-01-10T10:00',
  defaultValue: '2026-01-10T10:00',
  timeZone: undefined
};

/*
 * Tests.
 */

describe('checkIsControlValue', () => {
  test.each<readonly [ControlDescriptor, ControlValue, boolean]>([
    [SLIDER, 7, true],
    [SLIDER, 11, false],
    [SLIDER, 'loud', false],
    [PICKS, ['b'], true],
    [PICKS, ['c'], false],
    [{kind: 'toggle', id: 2, label: undefined, value: false}, 1, false],
    [{...SLIDER, step: 5}, 3.3, false],
    [{...SLIDER, step: 0.1}, 0.3, true],
    [DATE, '2026-01-31', true],
    [DATE, '2030-05-05', false],
    [DATE, '2026-02-31', false],
    [DATE_RANGE, ['2026-01-05', '2026-01-20'], true],
    [DATE_RANGE, ['2026-01-20', '2026-01-05'], false],
    [DATE_TIME, '2026-01-10T10:00', true],
    [DATE_TIME, '2026-01-10 10:00', false],
    [
      {
        kind: 'date',
        id: 3,
        label: undefined,
        value: '2026-10-29',
        defaultValue: '2026-10-29',
        min: undefined,
        max: undefined
      },
      '2026-10-30',
      true
    ]
  ])('reads whether %o could hold %o', (descriptor, value, isHeld) => {
    expect(checkIsControlValue(descriptor, value)).toBe(isHeld);
  });
});

describe('findUnheldControl', () => {
  test("refuses a descriptor the host can't draw, whatever its value", () => {
    const undrawable: readonly ControlDescriptor[] = [
      {...SLIDER, min: 10, max: 0},
      {...SLIDER, step: 0},
      {...SLIDER, defaultValue: 11},
      {...DATE, min: '2026-03-31', max: '2026-01-01'},
      {...DATE, defaultValue: '2030-01-01'},
      {...DATE_RANGE, defaultValue: ['2026-01-12', '2026-01-10']},
      {...DATE_TIME, timeZone: 'Mars/Olympus'},
      {...DATE_TIME, timeZone: '+05:00'},
      {...DATE_TIME, defaultValue: '2026-01-10 10:00'}
    ];

    for (const descriptor of undrawable) {
      expect(findUnheldControl([SLIDER, descriptor])).toBe(descriptor);
    }
    expect(
      findUnheldControl([SLIDER, DATE, DATE_RANGE, {...DATE_TIME, timeZone: 'America/New_York'}])
    ).toBeUndefined();
  });
});
