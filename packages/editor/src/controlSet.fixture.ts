import type {ControlDescriptor} from '@typerionlabs/runtime';

/*
 * Constants.
 */

/** Nine controls of every span a chart's cell gathers, each moved from where its author set it. */
export const NINE_CONTROLS: readonly ControlDescriptor[] = [
  {
    kind: 'range',
    id: 0,
    label: 'Amount band',
    min: 0,
    max: 100,
    step: 1,
    value: [20, 60],
    defaultValue: [10, 90],
    unit: '%',
    scale: 'linear',
    isReversed: false
  },
  {
    kind: 'number',
    id: 1,
    label: 'Daily goal',
    min: 0,
    max: undefined,
    step: undefined,
    value: 20,
    defaultValue: 20,
    unit: '%'
  },
  {
    kind: 'text',
    id: 2,
    label: 'Title',
    value: 'The week',
    defaultValue: 'The week',
    lines: 1,
    placeholder: undefined
  },
  {kind: 'text', id: 3, label: 'Notes', value: '', defaultValue: '', lines: 3, placeholder: undefined},
  {
    kind: 'date',
    id: 4,
    label: 'Week of',
    value: '2026-10-26',
    defaultValue: '2026-10-19',
    min: undefined,
    max: undefined
  },
  {
    kind: 'dateRange',
    id: 5,
    label: 'Away',
    value: ['2026-10-27', '2026-10-28'],
    defaultValue: ['2026-10-20', '2026-10-21'],
    min: undefined,
    max: undefined
  },
  {
    kind: 'datetime',
    id: 6,
    label: 'Reminder',
    value: '2026-10-29T09:00',
    defaultValue: '2026-10-22T09:00',
    timeZone: undefined
  },
  {kind: 'color', id: 7, label: 'Bar color', value: '#4682b4', defaultValue: '#1f77b4'},
  {
    kind: 'multiselect',
    id: 8,
    label: 'Days',
    options: ['Mon 26', 'Tue 27', 'Wed 28', 'Thu 29', 'Fri 30', 'Sat 31', 'Sun 1'].map(day => ({
      value: day,
      label: day,
      icon: undefined
    })),
    value: []
  }
];

/** The labels of `NINE_CONTROLS` whose control has a Reset, which every one moved from its author's value. */
export const RESET_LABELS: readonly string[] = ['Amount band', 'Week of', 'Away', 'Reminder', 'Bar color'];
