import type {Meta, StoryObj} from '@storybook/react-vite';
import {Button} from '@typerionlabs/ui';
import {useState} from 'react';

import {ShortcutsDialog} from '#/ShortcutsDialog.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof ShortcutsDialog> = {
  title: 'Editor/ShortcutsDialog',
  component: ShortcutsDialog,
  render: () => <ShortcutExample />,
  parameters: {controls: {disable: true}}
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};

/*
 * Components.
 */

function ShortcutExample() {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Keyboard shortcuts</Button>
      <ShortcutsDialog isOpen={isOpen} onOpenChange={setIsOpen} />
    </>
  );
}
