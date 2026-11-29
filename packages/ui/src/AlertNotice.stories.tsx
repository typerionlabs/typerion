import type {Meta, StoryObj} from '@storybook/react-vite';
import {fn} from 'storybook/test';

import {AlertNotice} from '#/AlertNotice.tsx';
import {Button} from '#/Button.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/AlertNotice',
  component: AlertNotice,
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof AlertNotice>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithAction: Story = {
  name: 'With action',
  args: {
    children: <p>The edits made here couldn’t be kept as a copy. They stay on this page.</p>,
    actions: <Button onPress={fn()}>Try again</Button>
  }
};
