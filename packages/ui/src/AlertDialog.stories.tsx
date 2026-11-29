import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {Button} from '#/Button.tsx';
import {AlertDialog} from '#/Dialog.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/AlertDialog',
  component: AlertDialog,
  args: {
    title: 'Delete “Orbits”?',
    isOpen: false,
    onOpenChange: () => undefined,
    onAction: () => undefined,
    cancelLabel: 'Keep it',
    actionLabel: 'Delete',
    children: undefined
  },
  parameters: {controls: {disable: true}},
  render: () => <DeleteDemo />
} satisfies Meta<typeof AlertDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {play: context => clickFirst(context, 'button')};

/*
 * Helpers.
 */

function DeleteDemo() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button tone="danger" onPress={() => setIsOpen(true)}>
        Delete
      </Button>
      <AlertDialog
        title="Delete “Orbits”?"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        cancelLabel="Keep it"
        actionLabel="Delete"
        tone="danger"
        onAction={() => setIsOpen(false)}
      >
        It’s gone for good, with its versions.
      </AlertDialog>
    </>
  );
}
