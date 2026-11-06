import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {Button} from '#/Button.tsx';
import {AlertDialog, Dialog} from '#/Dialog.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';
import {Switch} from '#/Switch.tsx';

/*
 * Constants.
 */

const meta = {
  component: Dialog,
  args: {
    title: 'Settings',
    isOpen: false,
    onOpenChange: () => undefined,
    actions: undefined,
    children: undefined
  },
  parameters: {controls: {disable: true}},
  render: () => <SettingsDemo problem={undefined} />
} satisfies Meta<typeof Dialog>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Opened by a press, with focus in it. */
export const Open: Story = {play: context => clickFirst(context, 'button')};

/** An action that failed says why above the buttons. */
export const WithProblem: Story = {
  render: () => <SettingsDemo problem="Your settings couldn’t be saved. Try again." />,
  play: context => clickFirst(context, 'button')
};

/** Asks before deleting, in the danger tone. */
export const Alert: Story = {
  render: () => <DeleteDemo />,
  play: context => clickFirst(context, 'button')
};

/*
 * Helpers.
 */

function SettingsDemo({problem}: {problem: string | undefined}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isVim, setIsVim] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Settings</Button>
      <Dialog
        title="Settings"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        problem={problem}
        actions={<Button slot="close">Done</Button>}
      >
        <Switch isSelected={isVim} onChange={setIsVim}>
          Vim key bindings
        </Switch>
      </Dialog>
    </>
  );
}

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
