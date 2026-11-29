import type {Meta, StoryObj} from '@storybook/react-vite';

import {StatusNotice} from '#/StatusNotice.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/StatusNotice',
  component: StatusNotice,
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof StatusNotice>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TextOnly: Story = {
  name: 'Text only',
  args: {children: <p>The edits made here are kept in this copy.</p>}
};
