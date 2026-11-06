import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {focusByKeyboard, hoverFirst, waitForTooltip} from '#/storybook.fixture.tsx';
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
export const OnHover: Story = {
  play: async context => {
    await hoverFirst(context, 'button');
    await waitForTooltip();
  }
};

/** Shown at once on keyboard focus. */
export const OnFocus: Story = {
  play: async () => {
    await focusByKeyboard();
    await waitForTooltip();
  }
};

export const WithoutShortcut: Story = {args: {shortcut: undefined}, play: OnFocus.play};
