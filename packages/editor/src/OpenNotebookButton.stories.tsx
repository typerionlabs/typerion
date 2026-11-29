import type {Meta, StoryObj} from '@storybook/react-vite';

import {OpenNotebookButton} from '#/OpenNotebookRow.tsx';
import {AppStoryHost} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof OpenNotebookButton> = {
  title: 'Editor/OpenNotebookButton',
  component: OpenNotebookButton,
  parameters: {controls: {disable: true}},
  render: () => <AppStoryHost>{host => <OpenNotebookButton host={host} />}</AppStoryHost>
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
