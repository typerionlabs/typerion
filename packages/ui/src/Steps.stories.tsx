import type {Meta, StoryObj} from '@storybook/react-vite';

import {Steps} from '#/Steps.tsx';

const meta = {
  title: 'UI/Steps',
  component: Steps,
  args: {
    label: 'Publishing progress',
    steps: [
      {label: 'Sending', state: 'done'},
      {label: 'Checking', state: 'done'},
      {label: 'Building', state: 'in-progress'},
      {label: 'Publishing', state: 'not-started'}
    ]
  },
  parameters: {
    controls: {disable: true},
    docs: {
      description: {
        component:
          'Steps shows any labeled sequence of progress states. These sample steps show its use in the publishing panel.'
      }
    }
  }
} satisfies Meta<typeof Steps>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Building: Story = {};

export const Failed: Story = {
  args: {
    steps: [
      {label: 'Sending', state: 'done'},
      {label: 'Checking', state: 'done'},
      {label: 'Building', state: 'failed', message: 'Publishing failed on our side. Try again.'},
      {label: 'Publishing', state: 'not-started'}
    ]
  }
};

export const Done: Story = {
  args: {steps: meta.args.steps.map(step => ({label: step.label, state: 'done'}))}
};
