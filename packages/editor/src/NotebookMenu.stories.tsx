import type {Meta, StoryObj} from '@storybook/react-vite';
import {expect, userEvent, waitFor, within} from 'storybook/test';

import {SAMPLE_ID} from '#/host.fixture.ts';
import {NotebookMenu} from '#/NotebookMenu.tsx';
import {AppStoryHost} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof NotebookMenu> = {
  title: 'Editor/NotebookMenu',
  component: NotebookMenu,
  parameters: {controls: {disable: true}},
  render: () => (
    <AppStoryHost>
      {host => (
        <NotebookMenu
          notebook={{id: SAMPLE_ID, title: 'Circle'}}
          store={host.store}
          ownerKey={undefined}
          onRemove={async id => {
            await host.store.remove(id);
          }}
        />
      )}
    </AppStoryHost>
  )
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Open: Story = {play: openMenu};
export const ConfirmingDeletion: Story = {
  name: 'Confirming deletion',
  play: async context => {
    await openMenu(context);
    await userEvent.click(within(document.body).getByRole('menuitem', {name: 'Delete…'}));
    await waitFor(() => expect(within(document.body).getByRole('alertdialog')).toBeVisible());
    const dialog = within(document.body).getByRole('alertdialog');
    await Promise.all(dialog.parentElement!.getAnimations().map(animation => animation.finished));
  }
};

/*
 * Helpers.
 */

async function openMenu({canvasElement}: {canvasElement: HTMLElement}) {
  await userEvent.click(within(canvasElement).getByRole('button', {name: 'More for Circle'}));
  await within(document.body).findByRole('menu');
}
