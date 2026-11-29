import type {Meta, StoryObj} from '@storybook/react-vite';

import {focusForTooltip, runThemeScript} from '#/storybook.fixture.tsx';
import {ThemeToggle} from '#/ThemeToggle.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/ThemeToggle',
  component: ThemeToggle,
  parameters: {controls: {disable: true}},
  decorators: [
    Story => {
      runThemeScript();
      return <Story />;
    }
  ]
} satisfies Meta<typeof ThemeToggle>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Its face and its name follow the theme the page shows. */
export const Default: Story = {};

/** Its name as a tooltip, from the keyboard. */
export const Focused: Story = {play: focusForTooltip};
