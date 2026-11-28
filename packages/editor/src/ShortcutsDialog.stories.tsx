import type {Meta, StoryObj} from '@storybook/react-vite';
import {Button} from '@typerionlabs/ui';
import {useState} from 'react';

import {ShortcutsDialog} from '#/ShortcutsDialog.tsx';

const meta = {
  component: ShortcutExample,
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof ShortcutExample>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};

function ShortcutExample() {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Keyboard shortcuts</Button>
      <ShortcutsDialog isOpen={isOpen} onOpenChange={setIsOpen} />
    </>
  );
}
