import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import type {ComponentProps} from 'react';
import {userEvent, within} from 'storybook/test';

import {focusByKeyboard} from '#/storybook.fixture.tsx';
import {ValueBox} from '#/ValueBox.tsx';
import {numberField} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/ValueBox',
  component: ValueBox,
  args: {
    id: 'mass-value',
    name: 'Mass',
    value: 4,
    min: -10,
    max: 10,
    className: numberField().input,
    onCommit: () => undefined
  },
  argTypes: {isDisabled: {control: 'boolean'}},
  parameters: {controls: {include: ['name', 'isDisabled']}},
  render: args => <KeptValue {...args} />
} satisfies Meta<typeof ValueBox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Focused: Story = {play: focusByKeyboard};
export const Disabled: Story = {args: {isDisabled: true}};
export const Unfinished: Story = {
  play: async ({canvasElement}) => {
    const input = within(canvasElement).getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, '1e');
  }
};

/*
 * Helpers.
 */

function KeptValue({value, ...props}: ComponentProps<typeof ValueBox>) {
  const [number, setNumber] = useState(value);
  return <ValueBox {...props} value={number} onCommit={setNumber} />;
}
