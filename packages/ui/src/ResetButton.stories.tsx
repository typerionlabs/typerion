import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import type {ComponentProps} from 'react';

import {ResetButton} from '#/ResetButton.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/ResetButton',
  component: ResetButton,
  args: {name: 'Mass', isAtDefault: false, className: '', onReset: () => undefined},
  argTypes: {isDisabled: {control: 'boolean'}},
  parameters: {controls: {include: ['name', 'isDisabled']}},
  render: args => <KeptReset {...args} />
} satisfies Meta<typeof ResetButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Focused: Story = {play: focusByKeyboard};
export const Disabled: Story = {args: {isDisabled: true}};
export const AtDefault: Story = {
  name: 'At default',
  args: {isAtDefault: true},
  argTypes: {isDisabled: {table: {disable: true}}}
};

/*
 * Helpers.
 */

function KeptReset({isAtDefault, ...props}: ComponentProps<typeof ResetButton>) {
  const [isReset, setIsReset] = useState(isAtDefault);
  return <ResetButton {...props} isAtDefault={isReset} onReset={() => setIsReset(true)} />;
}
