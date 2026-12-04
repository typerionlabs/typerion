import type {Meta, StoryObj} from '@storybook/react-vite';

import {settingsGlyph} from '#/deferredGlyphs.tsx';
import {closeGlyph, playGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Example, focusForTooltip, hoverForTooltip, pressFirst, Row} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/IconButton',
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
    shortcut: {control: 'text'},
    variant: {control: 'inline-radio', options: ['primary', 'secondary', 'quiet']},
    size: {control: 'inline-radio', options: ['md', 'sm']}
  },
  parameters: {controls: {include: ['label', 'shortcut', 'variant', 'size', 'isDisabled']}}
} satisfies Meta<typeof IconButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pending: Story = {args: {isPending: true}};

export const AccentGlyph: Story = {
  name: 'Accent glyph',
  args: {glyph: playGlyph, label: 'Run all', shortcut: undefined, variant: 'secondary'},
  render: args => <IconButton {...args} glyphTone="accent" />
};

/** Every look at both sizes. */
export const Looks: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <Example label="Primary, medium">
        <IconButton glyph={settingsGlyph} label="Settings" variant="primary" />
      </Example>
      <Example label="Secondary, medium">
        <IconButton glyph={settingsGlyph} label="Settings" variant="secondary" />
      </Example>
      <Example label="Quiet, medium">
        <IconButton glyph={closeGlyph} label="Close" variant="quiet" />
      </Example>
      <Example label="Secondary, small">
        <IconButton glyph={settingsGlyph} label="Settings" variant="secondary" size="sm" />
      </Example>
      <Example label="Quiet, small">
        <IconButton glyph={closeGlyph} label="Close" variant="quiet" size="sm" />
      </Example>
    </Row>
  )
};

export const Disabled: Story = {args: {variant: 'secondary', isDisabled: true}};

/** Keyboard focus rings it and shows its tooltip at once. */
export const Focused: Story = {play: focusForTooltip};

/** A resting mouse tints it, and shows its tooltip after a moment. */
export const Hovered: Story = {play: context => hoverForTooltip(context, 'button')};

export const Pressed: Story = {play: context => pressFirst(context, 'button')};
