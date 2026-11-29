import type {Meta, StoryObj} from '@storybook/react-vite';

import {NavigationProgress} from '#/Spinner.tsx';

const meta = {
  title: 'UI/NavigationProgress',
  component: NavigationProgress,
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof NavigationProgress>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
