import type {Meta, StoryObj} from '@storybook/react-vite';

import {SAMPLE_ID} from '#/host.fixture.ts';
import {SaveStatus} from '#/SaveStatus.tsx';
import {AppStoryHost} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof SaveStatus> = {
  title: 'Editor/SaveStatus',
  component: SaveStatus,
  parameters: {controls: {disable: true}},
  args: {saveState: {kind: 'saved'}, notebookId: SAMPLE_ID, confirmedAt: undefined},
  render: args => <AppStoryHost>{host => <SaveStatus {...args} store={host.store} />}</AppStoryHost>
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Saved: Story = {};
export const Saving: Story = {args: {saveState: {kind: 'saving'}}};
export const Conflict: Story = {args: {saveState: {kind: 'conflict', current: '2', problem: undefined}}};
export const FailedRetrying: Story = {
  name: 'Failed retrying',
  args: {saveState: {kind: 'failed', message: 'Storage is full.', retry: 'later'}}
};
export const FailedUntilNextEdit: Story = {
  name: 'Failed until next edit',
  args: {saveState: {kind: 'failed', message: 'This notebook is read-only.', retry: 'next-edit'}}
};
