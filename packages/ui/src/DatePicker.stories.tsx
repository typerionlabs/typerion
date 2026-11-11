import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {userEvent, within} from 'storybook/test';

import {DatePicker, DateRangePicker} from '#/DatePicker.tsx';
import type {DatePickerProps, DateRangePickerProps} from '#/DatePicker.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** How long a cold dev server may take to serve the picker's code. */
const PICKER_LOAD_MS = 10_000;

const meta = {
  component: DatePicker,
  args: {label: 'Launch', value: '2026-10-26', defaultValue: '2026-10-26', onChange: () => undefined},
  parameters: {controls: {include: ['label']}},
  render: args => <KeptDate {...args} />
} satisfies Meta<typeof DatePicker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Changed from where the author set it, so Reset can go back. */
export const Changed: Story = {args: {value: '2026-11-03'}};

/** A day between two bounds, with the days past them struck through in the calendar. */
export const Bounded: Story = {args: {min: '2026-10-05', max: '2026-10-28'}, play: openCalendar};

/** The calendar, six weeks tall in every month. */
export const Open: Story = {play: openCalendar};

/** A time on the clock in the zone the author fixed, named beside it. */
export const DateTime: Story = {
  args: {
    label: 'Lift-off',
    granularity: 'minute',
    value: '2026-10-29T09:00',
    defaultValue: '2026-10-29T09:00',
    timeZone: 'America/Los_Angeles'
  }
};

/** On a line too narrow for the field and its reset, the time goes under the day. */
export const DateTimeNarrow: Story = {
  ...DateTime,
  render: args => (
    <div className={css({width: 'pickerField.dateTime'})}>
      <KeptDate {...args} />
    </div>
  )
};

/** Two days, start then end, from one calendar. */
export const Range: Story = {
  render: args => <KeptRange label={args.label} />
};

export const RangeOpen: Story = {...Range, play: openCalendar};

/** On a line too narrow for the field and its reset, a range stacks its end under its start. */
export const RangeNarrow: Story = {
  render: args => (
    <div className={css({width: 'pickerField.dateTime'})}>
      <KeptRange label={args.label} />
    </div>
  )
};

/** A recorded day and range that can't change, with no handler, a day's moved from where it was set. */
export const Disabled: Story = {
  render: ({label}) => (
    <div className={css({display: 'grid', gap: 'authorControl.gap'})}>
      <DatePicker label={label} value="2026-11-03" defaultValue="2026-10-26" isDisabled />
      <DateRangePicker
        label="Week"
        value={['2026-10-12', '2026-10-18']}
        defaultValue={['2026-10-05', '2026-10-11']}
        isDisabled
      />
    </div>
  )
};

/*
 * Helpers.
 */

/** The day with its own value, so picking in a story shows. */
function KeptDate({value, ...props}: DatePickerProps) {
  const [day, setDay] = useState(value);
  return <DatePicker {...props} value={day} onChange={setDay} />;
}

function KeptRange({label}: Pick<DateRangePickerProps, 'label'>) {
  const start: DateRangePickerProps['value'] = ['2026-10-12', '2026-10-18'];
  const [range, setRange] = useState(start);
  return <DateRangePicker label={label} value={range} defaultValue={start} onChange={setRange} />;
}

/**
 * Opens the story's calendar once the picker has taken the resting field's place, which a cold dev
 * server serves slowly.
 * @sideEffect Presses the calendar button.
 */
async function openCalendar({canvasElement}: {canvasElement: HTMLElement}): Promise<void> {
  const canvas = within(canvasElement);
  await canvas.findAllByRole('spinbutton', {}, {timeout: PICKER_LOAD_MS});
  await userEvent.click(canvas.getByRole('button', {name: /Calendar/}));
  await within(document.body).findByRole('dialog');
}
