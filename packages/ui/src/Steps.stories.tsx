import type {Meta, StoryObj} from '@storybook/react-vite';

import {Steps} from '#/Steps.tsx';

const meta = {
  title: 'UI/Steps',
  component: Steps,
  args: {
    label: 'Calculation progress',
    steps: [
      {label: 'Reading', state: 'done'},
      {label: 'Checking', state: 'done'},
      {label: 'Calculating', state: 'in-progress'},
      {label: 'Finishing', state: 'not-started'}
    ]
  },
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof Steps>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Calculating: Story = {};

export const Failed: Story = {
  args: {
    steps: [
      {label: 'Reading', state: 'done'},
      {label: 'Checking', state: 'done'},
      {label: 'Calculating', state: 'failed', message: 'The calculation failed. Try again.'},
      {label: 'Finishing', state: 'not-started'}
    ]
  }
};

export const Done: Story = {
  args: {steps: meta.args.steps.map(step => ({label: step.label, state: 'done'}))}
};
