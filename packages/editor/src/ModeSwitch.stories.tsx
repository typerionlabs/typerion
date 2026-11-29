import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {ModeSwitch} from '#/ModeSwitch.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof ModeSwitch> = {
  title: 'Editor/ModeSwitch',
  component: ModeSwitch,
  parameters: {controls: {disable: true}},
  args: {mode: 'edit', isDisabled: false},
  render: args => <SwitchStory {...args} />
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Disabled: Story = {args: {isDisabled: true}};
export const Preview: Story = {args: {mode: 'read'}};

/*
 * Components.
 */

function SwitchStory(args: Parameters<typeof ModeSwitch>[0]) {
  const [mode, setMode] = useState(args.mode);
  return (
    <main>
      <ModeSwitch {...args} mode={mode} onModeChange={setMode} />
    </main>
  );
}
