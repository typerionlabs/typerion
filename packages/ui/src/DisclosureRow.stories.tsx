import type {Meta, StoryObj} from '@storybook/react-vite';
import {useId, useState} from 'react';

import {robotGlyph} from '#/deferredGlyphs.tsx';
import {DisclosureRow} from '#/DisclosureRow.tsx';
import type {DisclosureRowProps} from '#/DisclosureRow.tsx';
import {focusByKeyboard, hoverFirst} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/DisclosureRow',
  component: DisclosureRow,
  args: {label: 'Claude Code', glyph: robotGlyph, isDisabled: false, isExpanded: false, controls: undefined},
  parameters: {controls: {include: ['label', 'isDisabled']}},
  render: args => <TextColumnExample {...args} />
} satisfies Meta<typeof DisclosureRow>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TextColumnRow: Story = {name: 'Default'};
export const TextColumnRowHovered: Story = {name: 'Hovered', play: context => hoverFirst(context, 'button')};
export const TextColumnRowFocused: Story = {name: 'Focused', play: focusByKeyboard};

export const Expanded: Story = {args: {isExpanded: true}};

/*
 * Helpers.
 */

function TextColumnExample({
  isExpanded: initialIsExpanded,
  ...props
}: Pick<DisclosureRowProps, 'label' | 'glyph' | 'isDisabled' | 'isExpanded'>) {
  const [isExpanded, setIsExpanded] = useState(initialIsExpanded);
  const contentId = useId();
  return (
    <div className={css({padding: 'sidePanel', maxWidth: 'readableColumn'})}>
      <p>Write notebooks from your terminal.</p>
      <DisclosureRow
        {...props}
        isExpanded={isExpanded}
        controls={isExpanded ? contentId : undefined}
        onPress={() => setIsExpanded(!isExpanded)}
      />
      {isExpanded && <p id={contentId}>Run the setup command in your project folder.</p>}
    </div>
  );
}
