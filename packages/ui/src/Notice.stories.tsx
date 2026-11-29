import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {Notice} from '#/Notice.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Notice',
  component: Notice,
  args: {role: 'alert', children: undefined},
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof Notice>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TextOnly: Story = {
  name: 'Text only',
  args: {
    role: 'status',
    children: <p>The edits made here are kept in this copy.</p>
  }
};

export const WithAction: Story = {
  name: 'With action',
  args: {
    children: <p>The edits made here couldn’t be kept as a copy. They stay on this page.</p>,
    actions: <Button onPress={() => undefined}>Try again</Button>
  }
};

export const SeveralActions: Story = {
  name: 'Several actions',
  args: {
    children: (
      <>
        <p>This notebook was changed somewhere else since you opened it.</p>
        <p>Your edits couldn’t be saved. Check your connection and try again.</p>
      </>
    ),
    actions: (
      <>
        <Button variant="primary" onPress={() => undefined}>
          Keep mine
        </Button>
        <Button variant="quiet" onPress={() => undefined}>
          Download mine
        </Button>
        <Button onPress={() => undefined}>Take theirs</Button>
      </>
    )
  }
};
