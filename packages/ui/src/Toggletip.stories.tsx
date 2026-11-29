import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {clickFirst, focusForTooltip, hoverForTooltip, waitForTooltip} from '#/storybook.fixture.tsx';
import {Toggletip} from '#/Toggletip.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Toggletip',
  component: Toggletip,
  args: {
    tip: 'You have 100 notebooks, the most an account holds. Delete one to make room.',
    children: <Button aria-disabled>New notebook</Button>
  },
  parameters: {controls: {include: ['tip']}}
} satisfies Meta<typeof Toggletip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Shown after a resting mouse's delay, as a tooltip is. */
export const OnHover: Story = {name: 'Hovered', play: context => hoverForTooltip(context, 'button')};

/** Shown at once on keyboard focus. */
export const OnFocus: Story = {name: 'Focused', play: focusForTooltip};

/** Opened by a tap or a click, which a finger can do too. */
export const OnPress: Story = {
  name: 'Pressed',
  play: async context => {
    await clickFirst(context, 'button');
    await waitForTooltip();
  }
};
