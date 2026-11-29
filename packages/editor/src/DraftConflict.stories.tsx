import type {Meta, StoryObj} from '@storybook/react-vite';
import {fn} from 'storybook/test';

import {DraftConflict} from '#/DraftConflict.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'Editor/DraftConflict',
  component: DraftConflict,
  args: {
    problem: 'Your edits couldn’t be saved. Check your connection and try again.',
    onKeepMine: fn(),
    onDownloadMine: fn(),
    onTakeTheirs: fn()
  },
  argTypes: {
    onKeepMine: {table: {disable: true}},
    onDownloadMine: {table: {disable: true}},
    onTakeTheirs: {table: {disable: true}}
  }
} satisfies Meta<typeof DraftConflict>;

export default meta;

type Story = StoryObj<typeof meta>;

export const SeveralActions: Story = {name: 'Several actions'};
