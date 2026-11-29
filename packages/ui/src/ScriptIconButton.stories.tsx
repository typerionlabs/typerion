import type {Meta, StoryObj} from '@storybook/react-vite';

import {sidebarShowGlyph} from '#/glyphs.tsx';
import {ScriptIconButton} from '#/ScriptIconButton.tsx';
import {focusForTooltip, hoverForTooltip} from '#/storybook.fixture.tsx';

const meta = {
  title: 'UI/ScriptIconButton',
  component: ScriptIconButton,
  args: {label: 'Show sidebar', glyph: sidebarShowGlyph, variant: 'quiet', shortcut: 'Mod+B'},
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof ScriptIconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Hovered: Story = {play: context => hoverForTooltip(context, 'button')};
export const Focused: Story = {play: focusForTooltip};
