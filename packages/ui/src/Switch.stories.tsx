import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {focusByKeyboard} from '#/storybook.fixture.tsx';
import {Switch} from '#/Switch.tsx';
import type {SwitchProps} from '#/Switch.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Switch',
  component: Switch,
  args: {isSelected: false, onChange: () => undefined, isDisabled: false, children: 'Wrap long lines'},
  argTypes: {children: {control: 'text'}},
  parameters: {controls: {include: ['isDisabled', 'children']}},
  render: args => (
    <div className={css({maxWidth: 'readableColumn'})}>
      <ControlledSwitch {...args} />
    </div>
  )
} satisfies Meta<typeof Switch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const On: Story = {args: {isSelected: true}};

export const Focused: Story = {play: focusByKeyboard};

/** Its track fades and its name quiets, so it reads as unavailable on a touch screen too. */
export const Disabled: Story = {args: {isDisabled: true, isSelected: true}};

/*
 * Helpers.
 */

function ControlledSwitch({isSelected, ...props}: SwitchProps) {
  const [isShownSelected, setIsShownSelected] = useState(isSelected);
  return <Switch {...props} isSelected={isShownSelected} onChange={setIsShownSelected} />;
}
