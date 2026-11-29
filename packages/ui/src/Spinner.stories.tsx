import type {Meta, StoryObj} from '@storybook/react-vite';

import {Spinner} from '#/Spinner.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Spinner',
  component: Spinner,
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof Spinner>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
