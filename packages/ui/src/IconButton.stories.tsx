import type {Meta, StoryObj} from '@storybook/react-vite';

import {closeGlyph, settingsGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {focusByKeyboard, hoverFirst, pressFirst, Row, waitForTooltip} from '#/storybook.fixture.tsx';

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
export const Focused: Story = {
  play: async () => {
    await focusByKeyboard();
    await waitForTooltip();
  }
};

/** A resting mouse tints it, and shows its tooltip after a moment. */
export const Hovered: Story = {
  play: async context => {
    await hoverFirst(context, 'button');
    await waitForTooltip();
  }
};

export const Pressed: Story = {play: context => pressFirst(context, 'button')};
