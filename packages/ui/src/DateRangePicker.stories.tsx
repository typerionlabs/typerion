import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {DateRangePicker} from '#/DatePicker.tsx';
import type {DateRangePickerProps} from '#/DatePicker.tsx';
import {openCalendar} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/DateRangePicker',
  component: DateRangePicker,
  args: {
    label: 'Week',
    value: ['2026-10-12', '2026-10-18'],
    defaultValue: ['2026-10-12', '2026-10-18'],
    onChange: () => undefined
  },
  parameters: {controls: {include: ['label']}},
  render: args => <KeptRange {...args} />
} satisfies Meta<typeof DateRangePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Open: Story = {play: openCalendar};
export const Narrow: Story = {
  render: args => (
    <div className={css({width: 'pickerField.dateTime'})}>
      <KeptRange {...args} />
    </div>
  )
};
export const Disabled: Story = {
  render: ({label}) => (
    <DateRangePicker
      label={label}
      value={['2026-10-12', '2026-10-18']}
      defaultValue={['2026-10-05', '2026-10-11']}
      isDisabled
    />
  )
};

/*
 * Helpers.
 */

function KeptRange({value, ...props}: DateRangePickerProps) {
  const [range, setRange] = useState(value);
  return <DateRangePicker {...props} value={range} onChange={setRange} />;
}
