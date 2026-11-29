import type {Meta, StoryObj} from '@storybook/react-vite';

import {pauseGlyph, playGlyph, restartGlyph} from '#/glyphs.tsx';
import {NativeButton, NativeIconButton} from '#/NativeButton.tsx';
import {focusByKeyboard, focusForTooltip, hoverFirst, pressFirst, Row} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/NativeButton',
  component: NativeButton,
  args: {children: 'Play', onPress: () => undefined, variant: 'secondary', size: 'sm', isDisabled: false},
  argTypes: {
    variant: {control: 'inline-radio', options: ['primary', 'secondary', 'quiet']},
    size: {control: 'inline-radio', options: ['md', 'sm']}
  },
  parameters: {controls: {include: ['children', 'variant', 'size', 'isDisabled']}}
} satisfies Meta<typeof NativeButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Faded, so it reads as unavailable on a touch screen too. */
export const Disabled: Story = {args: {isDisabled: true}};

/** Its hover and press are the browser's own, gated to a device that hovers. */
export const Hovered: Story = {args: {variant: 'primary'}, play: context => hoverFirst(context, 'button')};

export const Pressed: Story = {play: context => pressFirst(context, 'button')};

export const Focused: Story = {play: focusByKeyboard};

/**
 * A clock's transport: play or pause as the glyph every player shows, named by its tooltip, and Restart
 * in words after its glyph.
 */
export const Clock: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <NativeIconButton size="sm" glyph={playGlyph} label="Play clock" onPress={() => undefined} />
      <NativeIconButton size="sm" glyph={pauseGlyph} label="Pause clock" onPress={() => undefined} />
      <NativeButton size="sm" glyph={restartGlyph} aria-label="Restart clock" onPress={() => undefined}>
        Restart
      </NativeButton>
    </Row>
  )
};

/** Keyboard focus shows an icon-only button's name at once. */
export const ClockFocused: Story = {name: 'Clock focused', ...Clock, play: focusForTooltip};
