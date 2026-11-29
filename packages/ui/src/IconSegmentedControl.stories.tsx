import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {previewGlyph} from '#/deferredGlyphs.tsx';
import {editGlyph} from '#/glyphs.tsx';
import {IconSegmentedControl} from '#/IconSegmentedControl.tsx';
import type {IconSegmentedControlProps} from '#/IconSegmentedControl.tsx';
import {hoverForTooltip} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/IconSegmentedControl',
  component: IconSegmentedControl,
  args: {
    label: 'Mode',
    shortcut: 'Mod+E',
    options: [
      {id: 'edit', label: 'Edit', icon: editGlyph},
      {id: 'preview', label: 'Preview', icon: previewGlyph}
    ],
    selected: 'edit',
    onChange: () => undefined
  },
  argTypes: {shortcut: {control: 'text'}},
  parameters: {controls: {include: ['label', 'shortcut']}},
  render: args => <ControlledIconSegmentedControl {...args} />
} satisfies Meta<typeof IconSegmentedControl<string>>;

export default meta;

type Story = StoryObj<typeof meta>;

export const IconsAlone: Story = {name: 'Hovered', play: context => hoverForTooltip(context, 'radio')};

/*
 * Helpers.
 */

function ControlledIconSegmentedControl({selected, ...props}: IconSegmentedControlProps<string>) {
  const [shown, setShown] = useState(selected);
  return <IconSegmentedControl {...props} selected={shown} onChange={setShown} />;
}
