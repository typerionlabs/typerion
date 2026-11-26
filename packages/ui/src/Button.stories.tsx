import type {Meta, StoryObj} from '@storybook/react-vite';
import {useId, useState} from 'react';

import {Button} from '#/Button.tsx';
import {chevronDownGlyph, chevronRightGlyph, robotGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {focusByKeyboard, hoverFirst, pressFirst, Row} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const LONG_LABEL = 'Import PLACES from cell:a-notebook-cell-whose-name-is-long';

const meta = {
  component: Button,
  args: {children: 'Save', variant: 'secondary', size: 'md', isDisabled: false, isPending: false},
  argTypes: {
    variant: {control: 'inline-radio', options: ['primary', 'secondary', 'quiet', 'insert', 'chip', 'text']},
    size: {control: 'inline-radio', options: ['md', 'sm']}
  },
  parameters: {
    controls: {include: ['children', 'pendingLabel', 'variant', 'size', 'isDisabled', 'isPending']}
  }
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pending: Story = {args: {isPending: true}};

export const ChangingLabel: Story = {
  args: {children: 'Sign in', pendingLabel: 'Signing in…', isPending: true}
};

/** Every look at both sizes, at rest and unavailable, and the danger tone for an action that destroys. */
export const Looks: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <Button variant="primary">Run all</Button>
      <Button variant="secondary">Share</Button>
      <Button variant="quiet">Cancel</Button>
      <Button variant="insert">+ Text</Button>
      <Button variant="chip" size="sm">
        No exports
      </Button>
      <Button variant="text">Waiting on stars</Button>
      <Button variant="primary" size="sm">
        Run
      </Button>
      <Button variant="secondary" size="sm">
        Share
      </Button>
      <Button variant="quiet" size="sm">
        Cancel
      </Button>
      <Button variant="primary" isDisabled>
        Run all
      </Button>
      <Button variant="secondary" isDisabled>
        Share
      </Button>
      <Button variant="quiet" isDisabled>
        Cancel
      </Button>
      <Button tone="danger">Delete</Button>
      <Button variant="primary" tone="danger">
        Delete
      </Button>
      <Button variant="quiet" tone="danger">
        Delete
      </Button>
    </Row>
  )
};

/**
 * A label longer than its room, at both sizes. By default it wraps inside the button. A title or a
 * column's name stays on one line and ends in an ellipsis.
 */
export const LongLabels: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <div className={css({display: 'grid', gap: 'control.inline', maxWidth: 'form.column'})}>
      <Button>{LONG_LABEL}</Button>
      <Button size="sm">{LONG_LABEL}</Button>
      <Button labelOverflow="truncates">
        <span>{LONG_LABEL}</span>
      </Button>
      <Button size="sm" labelOverflow="truncates">
        <span>{LONG_LABEL}</span>
      </Button>
    </div>
  )
};

export const Hovered: Story = {play: context => hoverFirst(context, 'button')};

export const Filled: Story = {args: {variant: 'primary'}};
export const Pressed: Story = {play: context => pressFirst(context, 'button')};

export const Focused: Story = {play: focusByKeyboard};

export const FilledHovered: Story = {
  args: {variant: 'primary'},
  play: context => hoverFirst(context, 'button')
};
export const FilledPressed: Story = {
  args: {variant: 'primary'},
  play: context => pressFirst(context, 'button')
};
export const Active: Story = {args: {'aria-pressed': true}};
export const ActiveHovered: Story = {
  args: {'aria-pressed': true},
  play: context => hoverFirst(context, 'button')
};
export const FilledActive: Story = {args: {variant: 'primary', 'aria-pressed': true}};
export const FilledActiveHovered: Story = {
  args: {variant: 'primary', 'aria-pressed': true},
  play: context => hoverFirst(context, 'button')
};

export const TextColumnRow: Story = {
  parameters: {controls: {disable: true}},
  render: () => <TextColumnExample />
};

export const TextColumnRowHovered: Story = {
  ...TextColumnRow,
  play: context => hoverFirst(context, 'button')
};

export const TextColumnRowFocused: Story = {...TextColumnRow, play: focusByKeyboard};

/*
 * Helpers.
 */

function TextColumnExample() {
  const [isExpanded, setIsExpanded] = useState(false);
  const contentId = useId();
  return (
    <div className={css({padding: 'sidePanel', maxWidth: 'readableColumn'})}>
      <p>Choose your agent for setup, then approve access.</p>
      <Button
        variant="textRow"
        aria-expanded={isExpanded}
        aria-controls={isExpanded ? contentId : undefined}
        onPress={() => setIsExpanded(!isExpanded)}
      >
        <Icon glyph={robotGlyph} />
        <span className={css({flex: '1', textAlign: 'start'})}>Claude Code</span>
        <Icon glyph={isExpanded ? chevronDownGlyph : chevronRightGlyph} />
      </Button>
      <p>Write notebooks from your terminal.</p>
      {isExpanded && <p id={contentId}>Run the setup command in your project folder.</p>}
    </div>
  );
}
