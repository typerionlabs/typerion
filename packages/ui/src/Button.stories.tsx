import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {focusByKeyboard, hoverFirst, pressFirst, Row} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  component: Button,
  args: {children: 'Save', variant: 'secondary', size: 'md', isDisabled: false},
  argTypes: {
    variant: {control: 'inline-radio', options: ['primary', 'secondary', 'quiet']},
    size: {control: 'inline-radio', options: ['md', 'sm']}
  },
  parameters: {controls: {include: ['children', 'variant', 'size', 'isDisabled']}}
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Every look at both sizes, at rest and unavailable, and the danger tone for an action that destroys. */
export const Looks: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <Button variant="primary">Run all</Button>
      <Button variant="secondary">Share</Button>
      <Button variant="quiet">Cancel</Button>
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

export const Hovered: Story = {play: context => hoverFirst(context, 'button')};

export const Pressed: Story = {play: context => pressFirst(context, 'button')};

export const Focused: Story = {play: focusByKeyboard};
