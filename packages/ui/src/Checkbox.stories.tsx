import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {Checkbox} from '#/Checkbox.tsx';
import type {CheckboxProps} from '#/Checkbox.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Checkbox',
  component: Checkbox,
  args: {
    isSelected: false,
    onChange: () => undefined,
    isDisabled: false,
    children: 'Also save its data cells'
  },
  argTypes: {
    children: {control: 'text'},
    isIndeterminate: {control: 'boolean'},
    isLabelHidden: {control: 'boolean'}
  },
  parameters: {
    controls: {include: ['isDisabled', 'isIndeterminate', 'isLabelHidden', 'children']}
  },
  render: args => <ControlledCheckbox {...args} />
} satisfies Meta<typeof Checkbox>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Checked: Story = {args: {isSelected: true}};

export const Focused: Story = {play: focusByKeyboard};

/** A dash, for a box over a list of which only some are picked. */
export const Indeterminate: Story = {args: {isIndeterminate: true}};

/** Its label names it for a screen reader alone, as a table row's box beside the row it picks. */
export const HiddenLabel: Story = {
  name: 'Hidden label',
  args: {isLabelHidden: true, children: 'Pick Mercury'}
};

/** Its box fades and its label quiets, so it reads as unavailable on a touch screen too. */
export const Disabled: Story = {args: {isDisabled: true, isSelected: true}};

/*
 * Helpers.
 */

function ControlledCheckbox({isSelected, ...props}: CheckboxProps) {
  const [isShownSelected, setIsShownSelected] = useState(isSelected);
  return <Checkbox {...props} isSelected={isShownSelected} onChange={setIsShownSelected} />;
}
