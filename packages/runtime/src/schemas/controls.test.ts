import * as v from 'valibot';
import {describe, expect, test} from 'vite-plus/test';

import {
  checkIsControlValue,
  checkIsRecordedFile,
  computeRecordedControls,
  reviveRecordedControls,
  describeReaderFileRefusal,
  controlDescriptorsSchema,
  controlSnapshotsSchema,
  findUnheldControl,
  MAX_OPTIONS,
  recordedControlDescriptorsSchema
} from '#/schemas/controls.ts';
import type {ControlDescriptor, ControlValue} from '#/schemas/controls.ts';
import {MAX_CONTROLS} from '#/schemas/limits.ts';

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

describe('reader-file input limits', () => {
  test.each([
    {name: 'one 100 MB file', sizes: [100_000_000], problem: undefined},
    {name: 'files totaling exactly 100 MB', sizes: [40_000_000, 60_000_000], problem: undefined},
    {
      name: 'one file above 100 MB',
      sizes: [100_000_001],
      problem: 'Files in one input are limited to 100 MB in total.'
    },
    {
      name: 'a combined total one byte above 100 MB',
      sizes: [40_000_000, 60_000_001],
      problem: 'Files in one input are limited to 100 MB in total.'
    }
  ])('checks metadata for $name without allocating file bytes', ({sizes, problem}) => {
    expect(describeReaderFileRefusal(sizes.map(size => ({size})))).toBe(problem);
  });

  test.each([
    {count: 1000, problem: undefined},
    {count: 1001, problem: 'Files in one input are limited to 1,000 files.'}
  ])('checks a $count-file selection independently of byte size', ({count, problem}) => {
    const metadata = Array.from({length: count}, () => ({size: 0}));
    expect(describeReaderFileRefusal(metadata)).toBe(problem);
  });

  test('two file inputs retain separate budgets at the actual descriptor boundary', () => {
    const controls: readonly ControlDescriptor[] = ['first', 'second'].map((key, id) => ({
      kind: 'file',
      id,
      key,
      label: key,
      accept: [],
      count: 'several',
      revision: 0,
      value: [{name: `${key}.csv`, size: 60_000_000, type: 'text/csv'}]
    }));
    expect(v.safeParse(controlDescriptorsSchema, controls).success).toBe(true);
  });
});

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

describe('controlSnapshotsSchema', () => {
  test('bounds saved state before reading its elements', () => {
    const snapshots = Array.from({length: MAX_CONTROLS + 1}, () => ({}));
    Object.defineProperty(snapshots, 0, {
      get: () => {
        throw new Error('Snapshot elements were read.');
      }
    });

    expect(v.is(controlSnapshotsSchema, snapshots)).toBe(false);
  });

  test('keeps author and export identity separate, including a clock checkpoint', () => {
    const snapshots = [
      {kind: 'toggle', id: 0, label: 'Pinned', exportName: 'enabled', value: true},
      {kind: 'play', id: 1, label: undefined, exportName: 'clock', value: {isPlaying: true, seconds: 1.25}}
    ];

    expect(v.parse(controlSnapshotsSchema, snapshots)).toEqual(snapshots);
  });

  test.each([
    {kind: 'unknown'},
    {id: MAX_CONTROLS},
    {label: 'x'.repeat(1001)},
    {exportName: 'x'.repeat(1001)},
    {value: 'not a toggle'},
    {kind: 'play', value: {isPlaying: true, seconds: -1}}
  ])('refuses malformed saved state %j', changed => {
    expect(
      v.is(controlSnapshotsSchema, [
        {kind: 'toggle', id: 0, label: undefined, exportName: 'flag', value: true, ...changed}
      ])
    ).toBe(false);
  });

  test('refuses duplicate control identities', () => {
    const saved = {kind: 'toggle', id: 0, label: undefined, exportName: 'flag', value: true};

    expect(v.is(controlSnapshotsSchema, [saved, saved])).toBe(false);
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

describe('chart controls', () => {
  test('qualifies time ranges by their live binding, extent and whole milliseconds', () => {
    const control: ControlDescriptor = {
      kind: 'chartPick',
      id: 0,
      label: undefined,
      bindingId: 'current-chart',
      axes: [{kind: 'time', channel: 'x', title: 'Time', extent: [0, 10], isDays: false}],
      value: [{kind: 'all'}]
    };
    const value: ControlValue = {
      bindingId: 'current-chart',
      pick: [{kind: 'range', range: [1, 5]}]
    };

    expect(checkIsControlValue(control, value)).toBe(true);
    expect(checkIsControlValue(control, {...value, bindingId: 'retired-chart'})).toBe(false);
    expect(checkIsControlValue(control, {...value, pick: [{kind: 'range', range: [1.5, 5]}]})).toBe(false);
    expect(checkIsControlValue(control, {...value, pick: [{kind: 'range', range: [-1, 5]}]})).toBe(false);
  });

  test('refuses points outside their source rows or an absent row authority', () => {
    const control: ControlDescriptor = {
      kind: 'chartPick',
      id: 0,
      label: undefined,
      bindingId: 'current-chart',
      axes: [{kind: 'points', channel: 'points', title: 'Rows'}],
      value: [{kind: 'all'}],
      rowCount: 2
    };
    const value: ControlValue = {
      bindingId: 'current-chart',
      pick: [{kind: 'points', points: [{series: 0, index: 1}]}]
    };

    expect(checkIsControlValue(control, value)).toBe(true);
    expect(checkIsControlValue({...control, rowCount: 1}, value)).toBe(false);
    expect(checkIsControlValue({...control, rowCount: undefined}, value)).toBe(false);
    expect(
      checkIsControlValue(control, {...value, pick: [{kind: 'points', points: [{series: 1, index: 0}]}]})
    ).toBe(false);
  });
});

describe('recorded controls', () => {
  test('keeps visible choices through JSON without retaining the live file capability', () => {
    const file: ControlDescriptor = {
      kind: 'file',
      id: 7,
      label: 'Notes',
      accept: ['.txt'],
      count: 'one',
      key: 'live-choice-secret',
      revision: 12,
      value: [{name: 'notes.txt', size: 3, type: 'text/plain'}]
    };
    const projected = computeRecordedControls([SLIDER, file]);
    const read = v.safeParse(recordedControlDescriptorsSchema, JSON.parse(JSON.stringify(projected)));
    if (!read.success) {
      throw new Error(JSON.stringify(read.issues));
    }

    expect(read.output[0]).toMatchObject({kind: 'slider', id: 0, value: 5, min: 0, max: 10});
    expect(read.output[1]).toEqual({
      kind: 'file',
      id: 7,
      label: 'Notes',
      accept: ['.txt'],
      count: 'one',
      value: [{name: 'notes.txt', size: 3, type: 'text/plain'}]
    });
    expect(v.is(recordedControlDescriptorsSchema, [file])).toBe(false);
  });

  test('keeps chart selection appearance without a replayable binding', () => {
    const chart: ControlDescriptor = {
      kind: 'chartPick',
      id: 2,
      label: undefined,
      bindingId: 'live-chart',
      axes: [{kind: 'points', channel: 'points', title: 'Rows'}],
      value: [{kind: 'points', points: [{series: 0, index: 1}]}],
      rowCount: 2
    };
    const projected = computeRecordedControls([chart]);

    expect(projected).toEqual([
      {
        kind: 'chartPick',
        id: 2,
        label: undefined,
        axes: chart.axes,
        value: chart.value,
        rowCount: 2
      }
    ]);
    expect(v.is(recordedControlDescriptorsSchema, [chart])).toBe(false);
    expect(v.safeParse(recordedControlDescriptorsSchema, JSON.parse(JSON.stringify(projected))).success).toBe(
      true
    );
  });

  test('revives stored controls as a page draws them, without their run identities', () => {
    const file: ControlDescriptor = {
      kind: 'file',
      id: 7,
      label: 'Notes',
      accept: ['.txt'],
      count: 'one',
      key: 'live-choice-secret',
      revision: 12,
      value: []
    };
    const chart: ControlDescriptor = {
      kind: 'chartPick',
      id: 2,
      label: undefined,
      bindingId: 'live-chart',
      axes: [{kind: 'points', channel: 'points', title: 'Rows'}],
      value: [{kind: 'points', points: [{series: 0, index: 1}]}],
      rowCount: 2
    };
    // An option with no icon, which JSON leaves out of the record.
    const choice: ControlDescriptor = {
      kind: 'choice',
      id: 3,
      label: 'Planet',
      options: [
        {value: 'mars', label: 'Mars', icon: undefined},
        {value: 'venus', label: 'Venus', icon: undefined}
      ],
      value: 'mars'
    };
    const live = [SLIDER, file, chart, choice];
    const stored = v.parse(
      recordedControlDescriptorsSchema,
      JSON.parse(JSON.stringify(computeRecordedControls(live)))
    );

    const [slider, revivedFile, revivedChart, revivedChoice] = reviveRecordedControls(stored);

    expect(revivedChoice).toEqual(choice);

    expect(slider).toEqual(SLIDER);
    expect(revivedFile).toEqual({...file, key: 'typerion-recorded', revision: 0});
    expect(revivedChart).toEqual({...chart, bindingId: 'typerion-recorded'});
    // A page holds a recorded file input until its cell's own run replaces it.
    expect([slider, revivedFile, revivedChart, revivedChoice].map(checkIsRecordedFile)).toEqual([
      false,
      true,
      false,
      false
    ]);
    expect(checkIsRecordedFile(file)).toBe(false);
  });

  test('bounds recorded accept lists without narrowing the live file API', () => {
    const recorded = {
      kind: 'file',
      id: 0,
      accept: Array.from({length: MAX_OPTIONS}, () => '.txt'),
      count: 'one',
      value: []
    };
    expect(v.safeParse(recordedControlDescriptorsSchema, [recorded]).success).toBe(true);
    const beyond = {...recorded, accept: [...recorded.accept, '.csv']};
    expect(v.safeParse(recordedControlDescriptorsSchema, [beyond]).success).toBe(false);
    expect(
      v.safeParse(controlDescriptorsSchema, [{...beyond, key: 'live-choice', revision: 0}]).success
    ).toBe(true);
  });

  test('refuses oversized recorded accept lists before visiting their entries', () => {
    const accept: string[] = [];
    accept.length = MAX_OPTIONS + 1;
    Object.defineProperty(accept, 0, {
      get() {
        throw new Error('Visited a rejected accepted-type entry.');
      }
    });
    const result = v.safeParse(recordedControlDescriptorsSchema, [
      {kind: 'file', id: 0, accept, count: 'one', value: []}
    ]);
    if (result.success) {
      throw new Error('The oversized accepted-type list was not refused.');
    }
    expect(result.issues[0].message).toContain(String(MAX_OPTIONS));
  });

  test('refuses duplicate recorded identities instead of merging unrelated controls', () => {
    expect(v.is(recordedControlDescriptorsSchema, [SLIDER, {...SLIDER, value: 8}])).toBe(false);
  });
});
