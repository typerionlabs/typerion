import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {KeyboardHint} from '#/KeyboardHint.tsx';
import {focusForTooltip} from '#/storybook.fixture.tsx';

const meta = {
  title: 'UI/KeyboardHint',
  component: KeyboardHint,
  args: {hint: 'Escape, then Tab leaves the editor.', children: <Button>Edit code</Button>},
  parameters: {controls: {include: ['hint']}}
} satisfies Meta<typeof KeyboardHint>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Unfocused: Story = {parameters: {controls: {disable: true}}};
export const Focused: Story = {play: focusForTooltip};
