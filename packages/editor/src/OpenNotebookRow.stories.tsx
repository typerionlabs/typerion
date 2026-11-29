import type {Meta, StoryObj} from '@storybook/react-vite';

import {OpenNotebookRow} from '#/OpenNotebookRow.tsx';
import {AppStoryHost} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof OpenNotebookRow> = {
  title: 'Editor/OpenNotebookRow',
  component: OpenNotebookRow,
  parameters: {controls: {disable: true}},
  render: () => <AppStoryHost>{host => <OpenNotebookRow host={host} />}</AppStoryHost>
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
