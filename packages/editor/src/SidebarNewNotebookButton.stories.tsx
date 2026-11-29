import type {Meta, StoryObj} from '@storybook/react-vite';

import {SidebarNewNotebookButton} from '#/SidebarNewNotebookButton.tsx';
import {AppStoryHost} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof SidebarNewNotebookButton> = {
  title: 'Editor/SidebarNewNotebookButton',
  component: SidebarNewNotebookButton,
  args: {creationProblemId: 'creation-problem'},
  parameters: {controls: {disable: true}},
  render: args => <AppStoryHost>{() => <SidebarNewNotebookButton {...args} />}</AppStoryHost>
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
