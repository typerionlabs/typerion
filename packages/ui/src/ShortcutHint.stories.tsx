import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {EarlyButton} from '#/EarlyButton.tsx';
import {ShortcutHint} from '#/ShortcutHint.tsx';

const meta = {
  title: 'UI/ShortcutHint',
  component: ShortcutHint,
  args: {shortcut: 'F12'},
  argTypes: {shortcut: {control: 'text'}},
  parameters: {controls: {include: ['shortcut']}},
  render: args => (
    <Button render={props => <EarlyButton {...props} aria-keyshortcuts={args.shortcut} />}>
      Go to definition
      <ShortcutHint {...args} />
    </Button>
  )
} satisfies Meta<typeof ShortcutHint>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
