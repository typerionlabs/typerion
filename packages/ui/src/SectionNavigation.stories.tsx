import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {settingsGlyph} from '#/deferredGlyphs.tsx';
import {fileOtherGlyph} from '#/glyphs.tsx';
import {SectionNavigation} from '#/SectionNavigation.tsx';
import {hoverFirst, pressFirst} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/SectionNavigation',
  component: SectionNavigation,
  args: {
    label: 'Settings sections',
    onChange: () => undefined,
    selected: undefined,
    sections: [
      {
        id: 'general',
        label: 'General',
        glyph: settingsGlyph,
        children: <p>Appearance and editor choices.</p>
      },
      {id: 'files', label: 'Files', glyph: fileOtherGlyph, children: <p>Choose where your files are kept.</p>}
    ]
  },
  render: function Example(args) {
    const [selected, setSelected] = useState(args.selected);
    return <SectionNavigation {...args} selected={selected} onChange={setSelected} />;
  },
  parameters: {controls: {include: ['label']}}
} satisfies Meta<typeof SectionNavigation>;

export default meta;

type Story = StoryObj<typeof meta>;

/*
 * Stories.
 */

export const Default: Story = {};
export const Phone: Story = {globals: {viewport: {value: 'phone', isRotated: false}}};
export const AddressedSection: Story = {name: 'Addressed section', args: {selected: 'files'}};
export const ActiveHovered: Story = {name: 'Active and hovered', play: context => hoverFirst(context, 'tab')};
export const Pressed: Story = {play: context => pressFirst(context, 'tab')};
