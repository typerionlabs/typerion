import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {NumberField} from '#/NumberField.tsx';
import type {NumberFieldProps} from '#/NumberField.tsx';
import {focusByKeyboard, Row} from '#/storybook.fixture.tsx';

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

/** Two fields as a range, either end left open while empty. */
export const Range: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <ControlledNumberField label="From" value={1.5} onChange={() => undefined} />
      <ControlledNumberField label="to" value={undefined} onChange={() => undefined} />
    </Row>
  )
};

export const Focused: Story = {play: focusByKeyboard};

export const Disabled: Story = {args: {isDisabled: true, value: 42}};

/*
 * Helpers.
 */

function ControlledNumberField({value, ...props}: NumberFieldProps) {
  const [shownValue, setShownValue] = useState(value);
  return <NumberField {...props} value={shownValue} onChange={setShownValue} />;
}
