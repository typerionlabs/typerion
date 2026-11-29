import type {Meta, StoryObj} from '@storybook/react-vite';

import {NewNotebookButton} from '#/NewNotebookButton.tsx';
import {AppStoryHost} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof NewNotebookButton> = {
  title: 'Editor/NewNotebookButton',
  component: NewNotebookButton,
  args: {creationProblemId: 'creation-problem'},
  parameters: {controls: {disable: true}},
  render: args => <AppStoryHost>{() => <NewNotebookButton {...args} />}</AppStoryHost>
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
