import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {playGlyph, renameGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {Example, focusByKeyboard, hoverFirst, pressFirst, Row} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const LONG_LABEL = 'Import PLACES from cell:a-notebook-cell-whose-name-is-long';

const meta = {
  title: 'UI/Button',
  component: Button,
  args: {children: 'Save', variant: 'secondary', size: 'md', isDisabled: false, isPending: false},
  argTypes: {
    variant: {control: 'inline-radio', options: ['primary', 'secondary', 'quiet', 'insert', 'chip', 'text']},
    size: {control: 'inline-radio', options: ['md', 'sm']}
  },
  parameters: {
    controls: {include: ['children', 'variant', 'size', 'isDisabled', 'isPending']}
  }
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pending: Story = {args: {isPending: true}};

export const AccentGlyph: Story = {
  name: 'Accent glyph',
  render: args => (
    <Button {...args} glyphTone="accent">
      <Icon glyph={playGlyph} size="label" />
      Run
    </Button>
  ),
  parameters: {controls: {include: ['size', 'isDisabled', 'isPending']}}
};

export const PendingWithIcon: Story = {
  name: 'Pending with icon',
  args: {isPending: true},
  render: args => (
    <Button {...args}>
      <Icon glyph={renameGlyph} size="label" />
      Edit a copy
    </Button>
  ),
  parameters: {controls: {include: ['variant', 'size', 'isDisabled', 'isPending']}}
};

/** Every look at both sizes, and the danger tone for an action that destroys. */
export const Looks: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <Example label="Primary, medium">
        <Button variant="primary">Run all</Button>
      </Example>
      <Example label="Secondary, medium">
        <Button variant="secondary">Share</Button>
      </Example>
      <Example label="Quiet, medium">
        <Button variant="quiet">Cancel</Button>
      </Example>
      <Example label="Insert, medium">
        <Button variant="insert">+ Text</Button>
      </Example>
      <Example label="Chip, small">
        <Button variant="chip" size="sm">
          No exports
        </Button>
      </Example>
      <Example label="Text, medium">
        <Button variant="text">Waiting on stars</Button>
      </Example>
      <Example label="Primary, small">
        <Button variant="primary" size="sm">
          Run
        </Button>
      </Example>
      <Example label="Secondary, small">
        <Button variant="secondary" size="sm">
          Share
        </Button>
      </Example>
      <Example label="Quiet, small">
        <Button variant="quiet" size="sm">
          Cancel
        </Button>
      </Example>
      <Example label="Secondary, danger">
        <Button tone="danger">Delete</Button>
      </Example>
      <Example label="Primary, danger">
        <Button variant="primary" tone="danger">
          Delete
        </Button>
      </Example>
      <Example label="Quiet, danger">
        <Button variant="quiet" tone="danger">
          Delete
        </Button>
      </Example>
    </Row>
  )
};

export const Disabled: Story = {args: {isDisabled: true}};

export const FilledDisabled: Story = {
  name: 'Filled and disabled',
  args: {variant: 'primary', isDisabled: true}
};

export const QuietDisabled: Story = {
  name: 'Quiet and disabled',
  args: {variant: 'quiet', isDisabled: true}
};

/**
 * A label longer than its room, at both sizes. By default it wraps inside the button. A title or a
 * column's name stays on one line and ends in an ellipsis.
 */
export const LongLabels: Story = {
  name: 'Long labels',
  parameters: {controls: {disable: true}},
  render: () => (
    <div className={css({display: 'grid', gap: 'control.inline', maxWidth: 'form.column'})}>
      <Example label="Wrapping, medium">
        <Button>{LONG_LABEL}</Button>
      </Example>
      <Example label="Wrapping, small">
        <Button size="sm">{LONG_LABEL}</Button>
      </Example>
      <Example label="Truncating, medium">
        <Button labelOverflow="truncates">
          <span>{LONG_LABEL}</span>
        </Button>
      </Example>
      <Example label="Truncating, small">
        <Button size="sm" labelOverflow="truncates">
          <span>{LONG_LABEL}</span>
        </Button>
      </Example>
    </div>
  )
};

export const Hovered: Story = {play: context => hoverFirst(context, 'button')};

export const Filled: Story = {args: {variant: 'primary'}};
export const Pressed: Story = {play: context => pressFirst(context, 'button')};

export const Focused: Story = {play: focusByKeyboard};

export const FilledHovered: Story = {
  name: 'Filled and hovered',
  args: {variant: 'primary'},
  play: context => hoverFirst(context, 'button')
};
export const FilledPressed: Story = {
  name: 'Filled and pressed',
  args: {variant: 'primary'},
  play: context => pressFirst(context, 'button')
};
export const Active: Story = {args: {'aria-pressed': true}};
export const ActiveHovered: Story = {
  name: 'Active and hovered',
  args: {'aria-pressed': true},
  play: context => hoverFirst(context, 'button')
};
export const FilledActive: Story = {
  name: 'Filled and active',
  args: {variant: 'primary', 'aria-pressed': true}
};
export const FilledActiveHovered: Story = {
  name: 'Filled, active and hovered',
  args: {variant: 'primary', 'aria-pressed': true},
  play: context => hoverFirst(context, 'button')
};
