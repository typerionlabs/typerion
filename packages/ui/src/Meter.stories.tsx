import type {Meta, StoryObj} from '@storybook/react-vite';

import {Meter} from '#/Meter.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Meter',
  component: Meter,
  args: {
    label: 'Space used',
    value: 8,
    maxValue: 30,
    valueText: '8 of 30 GB used',
    detail: 'Frees up as old files expire.'
  },
  parameters: {controls: {disable: true}},
  render: args => (
    <div className={css({maxWidth: 'readableColumn'})}>
      <Meter {...args} />
    </div>
  )
} satisfies Meta<typeof Meter>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Typical: Story = {};

export const Empty: Story = {args: {value: 0, valueText: '0 of 30 GB used'}};

/** Near or at its whole, the bar takes the warning color. */
export const NearlyFull: Story = {args: {value: 27, valueText: '27 of 30 GB used', tone: 'warning'}};

export const Full: Story = {args: {value: 30, valueText: '30 of 30 GB used', tone: 'warning'}};

/** Its rows keep their height, empty and busy, until the value is known. */
export const Pending: Story = {args: {value: undefined, valueText: undefined, detail: ' '}};
