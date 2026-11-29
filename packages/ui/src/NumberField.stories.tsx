import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {NumberField} from '#/NumberField.tsx';
import type {NumberFieldProps} from '#/NumberField.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/NumberField',
  component: NumberField,
  args: {label: 'From', value: undefined, onChange: () => undefined, isDisabled: false},
  parameters: {controls: {include: ['label', 'minValue', 'maxValue', 'step', 'isDisabled']}},
  render: args => <ControlledNumberField {...args} />
} satisfies Meta<typeof NumberField>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Focused: Story = {play: focusByKeyboard};

export const Disabled: Story = {args: {isDisabled: true, value: 42}};

/*
 * Helpers.
 */

function ControlledNumberField({value, ...props}: NumberFieldProps) {
  const [shownValue, setShownValue] = useState(value);
  return <NumberField {...props} value={shownValue} onChange={setShownValue} />;
}
