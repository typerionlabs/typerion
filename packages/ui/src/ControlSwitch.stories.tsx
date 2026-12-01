import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import type {ComponentProps} from 'react';

import {ControlSwitch} from '#/ControlSwitch.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/ControlSwitch',
  component: ControlSwitch,
  args: {label: 'Fill the gauge', isSelected: false, onChange: () => undefined},
  parameters: {controls: {include: ['label']}},
  render: args => (
    <div className={css({width: 'controlColumn'})}>
      <KeptSwitch {...args} />
    </div>
  )
} satisfies Meta<typeof ControlSwitch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Off: Story = {};

export const On: Story = {args: {isSelected: true}};

export const Focused: Story = {play: focusByKeyboard};

/*
 * Helpers.
 */

function KeptSwitch({isSelected, ...props}: ComponentProps<typeof ControlSwitch>) {
  const [isOn, setIsOn] = useState(isSelected);
  return <ControlSwitch {...props} isSelected={isOn} onChange={setIsOn} />;
}
