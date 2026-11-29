import type {Meta, StoryObj} from '@storybook/react-vite';

import {InfoTip} from '#/InfoTip.tsx';
import {clickFirst, waitForTooltip} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/InfoTip',
  component: InfoTip,
  args: {
    size: 'sm',
    label: 'About shared with you',
    tip: 'Notebooks others shared with you by link. Only their owner can change them.'
  },
  argTypes: {size: {control: 'inline-radio', options: ['md', 'sm']}},
  parameters: {controls: {include: ['label', 'tip', 'size']}},
  render: args => (
    <p className={css({display: 'flex', alignItems: 'center', gap: 'control.gap', fontSize: 'row.heading'})}>
      Shared with you
      <InfoTip {...args} />
    </p>
  )
} satisfies Meta<typeof InfoTip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const InlineTip: Story = {name: 'Default'};
export const InlineTipOpen: Story = {
  name: 'Open',
  play: async context => {
    await clickFirst(context, 'button');
    await waitForTooltip();
  }
};
