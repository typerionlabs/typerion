import type {Meta, StoryObj} from '@storybook/react-vite';

import {playGlyph} from '#/glyphs.tsx';
import {NativeIconButton} from '#/NativeButton.tsx';
import {focusForTooltip, hoverForTooltip, pressFirst} from '#/storybook.fixture.tsx';

const meta = {
  title: 'UI/NativeIconButton',
  component: NativeIconButton,
  args: {label: 'Play clock', glyph: playGlyph, size: 'sm', onPress: () => undefined},
  argTypes: {
    isDisabled: {control: 'boolean'},
    shortcut: {control: 'text'},
    size: {control: 'inline-radio', options: ['md', 'sm']}
  },
  parameters: {controls: {include: ['label', 'size', 'isDisabled', 'shortcut']}}
} satisfies Meta<typeof NativeIconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Hovered: Story = {play: context => hoverForTooltip(context, 'button')};
export const Focused: Story = {play: focusForTooltip};
export const Disabled: Story = {args: {isDisabled: true}};
export const Pressed: Story = {play: context => pressFirst(context, 'button')};
