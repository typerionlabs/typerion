import type {Meta, StoryObj} from '@storybook/react-vite';

import {AppShell} from '#/AppShell.tsx';
import {SAMPLE_ID} from '#/host.fixture.ts';
import {AppStoryHost} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof AppShell> = {
  title: 'Editor/AppShell',
  component: AppShell,
  parameters: {controls: {disable: true}, layout: 'fullscreen'},
  args: {currentId: SAMPLE_ID},
  render: args => (
    <AppStoryHost>
      {() => (
        <AppShell {...args}>
          <h1>Notebook workspace</h1>
        </AppShell>
      )}
    </AppStoryHost>
  )
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const NoNotebookSelected: Story = {name: 'No notebook selected', args: {currentId: undefined}};
