import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {focusForTooltip, hoverForTooltip} from '#/storybook.fixture.tsx';
import {Tooltip} from '#/Tooltip.tsx';

/*
 * Constants.
 */

const meta = {
  component: Tooltip,
  args: {
    label: 'Runs every cell from the top',
    shortcut: 'Mod+Shift+Enter',
    children: <Button>Run all</Button>
  },
  parameters: {controls: {include: ['label', 'shortcut']}}
} satisfies Meta<typeof Tooltip>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Shown after a resting mouse's delay. */
export const OnHover: Story = {play: context => hoverForTooltip(context, 'button')};

/** Shown at once on keyboard focus. */
export const OnFocus: Story = {play: focusForTooltip};

export const WithoutShortcut: Story = {args: {shortcut: undefined}, play: focusForTooltip};
