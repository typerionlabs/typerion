import '#/index.css';
import {Button, Dialog, TextField} from '@typerionlabs/ui';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {ModeSwitch} from '#/ModeSwitch.tsx';
import type {NotebookMode} from '#/types/chrome.ts';

/*
 * Constants.
 */

const MODE_KEYS = '{ControlOrMeta>}e{/ControlOrMeta}';

/*
 * Tests.
 */

test('Edit and Preview switch from a field, but their shortcut leaves a native modal owner alone', async () => {
  const screen = await render(<ModePage />);
  const edit = screen.getByRole('radio', {name: 'Edit', exact: true});
  const preview = screen.getByRole('radio', {name: 'Preview', exact: true});
  const previewElement = preview.element();
  await expect.element(edit).toBeChecked();
  await userEvent.click(screen.getByRole('textbox', {name: 'Draft source'}));
  await userEvent.keyboard(MODE_KEYS);
  await expect.element(preview).toBeChecked();

  await userEvent.click(screen.getByRole('button', {name: 'Open settings', exact: true}));
  const dialog = screen.getByRole('dialog', {name: 'Settings', exact: true});
  await expect.element(dialog).toBeVisible();
  await userEvent.keyboard(MODE_KEYS);
  await expect.element(previewElement).toBeChecked();
  await userEvent.click(dialog.getByRole('button', {name: 'Close', exact: true}));
  await expect.element(dialog).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('textbox', {name: 'Draft source'}));
  await userEvent.keyboard(MODE_KEYS);
  await expect.element(edit).toBeChecked();
  await userEvent.click(preview.element().closest('label')!);
  await expect.element(preview).toBeChecked();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

/*
 * Helpers.
 */

function ModePage() {
  const [mode, setMode] = useState<NotebookMode>('edit');
  const [source, setSource] = useState('export const value = 42;');
  const [isOpen, setIsOpen] = useState(false);
  return (
    <main>
      <h1>Notebook</h1>
      <ModeSwitch mode={mode} onModeChange={setMode} />
      <TextField label="Draft source" value={source} onChange={setSource} autoComplete="off" />
      <Button onPress={() => setIsOpen(true)}>Open settings</Button>
      <Dialog
        title="Settings"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        actions={<Button slot="close">Close</Button>}
      >
        <p>Appearance settings</p>
      </Dialog>
    </main>
  );
}
