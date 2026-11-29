import type {Meta, StoryObj} from '@storybook/react-vite';

import {KeyboardShortcut} from '#/KeyboardShortcut.tsx';

const meta = {
  title: 'UI/KeyboardShortcut',
  component: KeyboardShortcut,
  args: {shortcut: 'Mod+Enter', exposure: 'content'},
  argTypes: {shortcut: {control: 'text'}},
  parameters: {controls: {include: ['shortcut']}}
} satisfies Meta<typeof KeyboardShortcut>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Shifted: Story = {args: {shortcut: 'Mod+Shift+Enter'}};
