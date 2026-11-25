import type {Meta, StoryObj} from '@storybook/react-vite';

import {CopyBlock} from '#/CopyBlock.tsx';

/*
 * Constants.
 */

const meta = {
  component: CopyBlock,
  args: {
    text: 'Read https://typerion.ai/llms.txt so you can write Typerion notebooks. Then tell me what you can help me make.',
    label: 'Copy prompt'
  },
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof CopyBlock>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Prompt: Story = {args: {variant: 'primary'}};
export const Command: Story = {
  args: {
    text: 'claude mcp add --scope project --transport http typerion https://typerion.dev/mcp',
    label: 'Copy command'
  }
};
export const Address: Story = {args: {text: 'https://typerion.dev/mcp', label: 'Copy address'}};
