import type {Meta, StoryObj} from '@storybook/react-vite';

import {DrawingPending} from '#/RecordedHeight.tsx';

const meta = {
  title: 'Editor/DrawingPending',
  component: DrawingPending,
  parameters: {controls: {disable: true}},
  decorators: [
    Story => (
      <main style={{display: 'grid', height: 300}}>
        <Story />
      </main>
    )
  ]
} satisfies Meta<typeof DrawingPending>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = {};
