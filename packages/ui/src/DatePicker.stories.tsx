import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {DatePicker} from '#/DatePicker.tsx';
import type {DatePickerProps} from '#/DatePicker.tsx';
import {openCalendar} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/DatePicker',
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
  name: 'With time',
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
  name: 'With time on a narrow line',
  render: args => (
    <div className={css({width: 'pickerField.dateTime'})}>
      <KeptDate {...args} />
    </div>
  )
};

/** A recorded day that can't change, moved from where it was set. */
export const Disabled: Story = {
  render: ({label}) => <DatePicker label={label} value="2026-11-03" defaultValue="2026-10-26" isDisabled />
};

/*
 * Helpers.
 */

/** The day with its own value, so picking in a story shows. */
function KeptDate({value, ...props}: DatePickerProps) {
  const [day, setDay] = useState(value);
  return <DatePicker {...props} value={day} onChange={setDay} />;
}
