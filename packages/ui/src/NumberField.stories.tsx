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
  argTypes: {
    minValue: {control: 'number'},
    maxValue: {control: 'number'},
    step: {control: {type: 'number', min: 1}}
  },
  parameters: {controls: {include: ['label', 'isDisabled']}},
  render: args => <ControlledNumberField {...args} />
} satisfies Meta<typeof NumberField>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  parameters: {
    controls: {
      include: ['label', 'minValue', 'maxValue', 'step', 'isDisabled'],
      untested: {
        minValue: 'Bounds the next committed edit while the initial field is empty.',
        maxValue: 'Bounds the next committed edit while the initial field is empty.',
        step: 'Changes keyboard increments rather than the initial empty value.'
      }
    }
  }
};

export const Focused: Story = {...Default, play: focusByKeyboard};

export const Disabled: Story = {
  args: {isDisabled: true, value: 42},
  parameters: {controls: {include: ['label', 'maxValue', 'isDisabled']}}
};

/*
 * Helpers.
 */

function ControlledNumberField({value, ...props}: NumberFieldProps) {
  const [shownValue, setShownValue] = useState(value);
  return <NumberField {...props} value={shownValue} onChange={setShownValue} />;
}
