import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {DateTimePicker} from '#/DateTimePicker.tsx';
import type {DateTimePickerProps} from '#/DateTimePicker.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/DateTimePicker',
  component: DateTimePicker,
  args: {
    label: 'Lift-off',
    value: '2026-10-29T09:00',
    defaultValue: '2026-10-29T09:00',
    timeZone: 'America/Los_Angeles',
    onChange: () => undefined
  },
  parameters: {controls: {include: ['label']}},
  render: args => <KeptDateTime {...args} />
} satisfies Meta<typeof DateTimePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** On a line too narrow for the field and its reset, the time goes under the day. */
export const Narrow: Story = {
  render: args => (
    <div className={css({width: 'pickerField.dateTime'})}>
      <KeptDateTime {...args} />
    </div>
  )
};

/*
 * Helpers.
 */

function KeptDateTime({value, ...props}: DateTimePickerProps) {
  const [clock, setClock] = useState(value);
  return <DateTimePicker {...props} value={clock} onChange={setClock} />;
}
