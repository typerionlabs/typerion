import type {Meta, StoryObj} from '@storybook/react-vite';

import {closeGlyph, infoFilledGlyph, infoGlyph, settingsGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {
  clickFirst,
  focusForTooltip,
  hoverForTooltip,
  pressFirst,
  Row,
  waitForTooltip
} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  component: IconButton,
  args: {
    glyph: closeGlyph,
    label: 'Close',
    shortcut: 'Escape',
    variant: 'quiet',
    size: 'md',
    isDisabled: false
  },
  argTypes: {
    variant: {control: 'inline-radio', options: ['primary', 'secondary', 'quiet']},
    size: {control: 'inline-radio', options: ['md', 'sm']}
  },
  parameters: {controls: {include: ['label', 'shortcut', 'variant', 'size', 'isDisabled']}}
} satisfies Meta<typeof IconButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Every look at both sizes, at rest and unavailable. */
export const Looks: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <IconButton glyph={settingsGlyph} label="Settings" variant="primary" />
      <IconButton glyph={settingsGlyph} label="Settings" variant="secondary" />
      <IconButton glyph={closeGlyph} label="Close" variant="quiet" />
      <IconButton glyph={settingsGlyph} label="Settings" variant="secondary" size="sm" />
      <IconButton glyph={closeGlyph} label="Close" variant="quiet" size="sm" />
      <IconButton glyph={settingsGlyph} label="Settings" variant="secondary" isDisabled />
    </Row>
  )
};

/** Keyboard focus rings it and shows its tooltip at once. */
export const Focused: Story = {play: focusForTooltip};

/** A resting mouse tints it, and shows its tooltip after a moment. */
export const Hovered: Story = {play: context => hoverForTooltip(context, 'button')};

export const Pressed: Story = {play: context => pressFirst(context, 'button')};

/**
 * An ⓘ beside a list's heading: muted with no tint box, it opens its tip on hover, focus or a tap, and turns
 * to its filled face in the text's color while active.
 */
export const InlineTip: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <p className={css({display: 'flex', alignItems: 'center', gap: 'control.gap', fontSize: 'row.heading'})}>
      Shared with you
      <IconButton
        glyph={infoGlyph}
        activeGlyph={infoFilledGlyph}
        variant="inline"
        size="sm"
        label="About shared with you"
        tip="Notebooks others shared with you by link. Only their owner can change them."
      />
    </p>
  )
};

/** Opened by a tap or a click, its filled face shows while the tip is open. */
export const InlineTipOpen: Story = {
  ...InlineTip,
  play: async context => {
    await clickFirst(context, 'button');
    await waitForTooltip();
  }
};
