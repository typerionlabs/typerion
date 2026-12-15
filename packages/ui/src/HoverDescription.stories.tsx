import type {Meta, StoryObj} from '@storybook/react-vite';

import {HoverDescription} from '#/HoverDescription.tsx';
import {hoverForTooltip} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/HoverDescription',
  component: HoverDescription,
  args: {
    description: '~/notes/notebooks',
    children: describedBy => <h2 aria-describedby={describedBy}>notebooks</h2>
  },
  parameters: {controls: {include: ['description']}}
} satisfies Meta<typeof HoverDescription>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Shown after a resting mouse's delay. */
export const Hovered: Story = {play: context => hoverForTooltip(context, 'heading')};
