import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import type {ComponentProps} from 'react';

import {ExactNumberField} from '#/ExactNumberField.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/ExactNumberField',
  component: ExactNumberField,
  args: {label: 'Mass', value: 4, onChange: () => undefined, isDisabled: false},
  argTypes: {minValue: {control: 'number'}, maxValue: {control: 'number'}},
  parameters: {
    controls: {
      include: ['label', 'minValue', 'maxValue', 'isDisabled'],
      untested: {maxValue: 'Bounds the next committed edit without changing the current value.'}
    }
  },
  render: args => <KeptNumber {...args} />
} satisfies Meta<typeof ExactNumberField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Focused: Story = {play: focusByKeyboard};
export const Disabled: Story = {
  args: {isDisabled: true},
  argTypes: {maxValue: {table: {disable: true}}}
};

/*
 * Helpers.
 */

function KeptNumber({value, ...props}: ComponentProps<typeof ExactNumberField>) {
  const [number, setNumber] = useState(value);
  return <ExactNumberField {...props} value={number} onChange={setNumber} />;
}
