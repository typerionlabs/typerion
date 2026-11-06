import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {editGlyph, previewGlyph} from '#/glyphs.tsx';
import {SegmentedControl} from '#/SegmentedControl.tsx';
import type {SegmentedControlProps} from '#/SegmentedControl.tsx';
import {focusByKeyboard, hoverForTooltip} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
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

/** Keyboard focus rings the chosen option, and the arrow keys move the choice. */
export const Focused: Story = {play: focusByKeyboard};

/** Icons alone, each named by its tooltip, which gives the key that switches too. */
export const IconsAlone: Story = {
  args: {
    label: 'Mode',
    show: 'icon',
    shortcut: 'Mod+E',
    options: [
      {id: 'edit', label: 'Edit', icon: editGlyph},
      {id: 'preview', label: 'Preview', icon: previewGlyph}
    ],
    selected: 'edit'
  },
  play: context => hoverForTooltip(context, 'radio')
};

/*
 * Helpers.
 */

/** The control with its own choice, so pressing an option in a story moves the pill. */
function ControlledSegmentedControl({selected, ...props}: SegmentedControlProps<string>) {
  const [shown, setShown] = useState(selected);
  return <SegmentedControl {...props} selected={shown} onChange={setShown} />;
}
