import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {expect, userEvent, within} from 'storybook/test';

import {DraftConflict} from '#/DraftConflict.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof DraftConflict> = {
  title: 'Editor/DraftConflict',
  component: DraftConflict,
  parameters: {controls: {disable: true}},
  args: {problem: undefined},
  render: args => <ConflictStory problem={args.problem} />
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const SaveFailed: Story = {
  name: 'Save failed',
  args: {problem: 'Your edits couldn’t be saved. Check your connection and try again.'}
};
export const ConfirmingReplacement: Story = {
  name: 'Confirming replacement',
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', {name: 'Take theirs'}));
    await expect(canvas.getByRole('button', {name: 'Replace'})).toBeVisible();
  }
};

/*
 * Components.
 */

function ConflictStory({problem}: {problem: string | undefined}) {
  const [action, setAction] = useState('');
  return (
    <main>
      <DraftConflict
        problem={problem}
        onKeepMine={() => setAction('Kept this version.')}
        onDownloadMine={() => setAction('Download requested.')}
        onTakeTheirs={() => setAction('Replaced with the saved version.')}
      />
      <p role="status">{action}</p>
    </main>
  );
}
