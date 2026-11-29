import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {SegmentedControl} from '#/SegmentedControl.tsx';
import type {SegmentedControlProps} from '#/SegmentedControl.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/SegmentedControl',
  component: SegmentedControl,
  args: {
    label: 'Appearance',
    options: [
      {id: 'system', label: 'System'},
      {id: 'light', label: 'Light'},
      {id: 'dark', label: 'Dark'}
    ],
    selected: 'system',
    onChange: () => undefined
  },
  parameters: {controls: {include: ['label']}},
  render: args => <ControlledSegmentedControl {...args} />
} satisfies Meta<typeof SegmentedControl<string>>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Arrows move keyboard focus. Space or Enter selects the focused option. */
export const Focused: Story = {play: focusByKeyboard};

/*
 * Helpers.
 */

/** The control with its own choice, so pressing an option in a story moves the pill. */
function ControlledSegmentedControl({selected, ...props}: SegmentedControlProps<string>) {
  const [shown, setShown] = useState(selected);
  return <SegmentedControl {...props} selected={shown} onChange={setShown} />;
}
