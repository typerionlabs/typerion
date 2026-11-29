import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {Button} from '#/Button.tsx';
import {Dialog} from '#/Dialog.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';
import {Switch} from '#/Switch.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Dialog',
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
  name: 'With problem',
  render: () => <SettingsDemo problem="Your settings couldn’t be saved. Try again." />,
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
      <Dialog title="Settings" isOpen={isOpen} onOpenChange={setIsOpen} problem={problem}>
        <Switch isSelected={isVim} onChange={setIsVim}>
          Vim key bindings
        </Switch>
      </Dialog>
    </>
  );
}
