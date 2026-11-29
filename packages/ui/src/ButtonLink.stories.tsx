import type {Meta, StoryObj} from '@storybook/react-vite';

import {ButtonLink} from '#/ButtonLink.tsx';
import {focusByKeyboard, hoverFirst, pressFirst, Row} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/ButtonLink',
  component: ButtonLink,
  args: {href: '#new', children: 'New notebook', variant: 'secondary', size: 'md'},
  argTypes: {
    children: {control: 'text'},
    variant: {control: 'inline-radio', options: ['primary', 'secondary', 'quiet']},
    size: {control: 'inline-radio', options: ['md', 'sm']}
  },
  parameters: {controls: {include: ['children', 'variant', 'size']}}
} satisfies Meta<typeof ButtonLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Every look at both sizes. */
export const Looks: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <ButtonLink href="#new" variant="primary">
        New notebook
      </ButtonLink>
      <ButtonLink href="#guide" variant="secondary">
        Guide
      </ButtonLink>
      <ButtonLink href="#home" variant="quiet">
        Home
      </ButtonLink>
      <ButtonLink href="#new" variant="primary" size="sm">
        New
      </ButtonLink>
      <ButtonLink href="#guide" variant="secondary" size="sm">
        Guide
      </ButtonLink>
    </Row>
  )
};

export const Hovered: Story = {play: context => hoverFirst(context, 'link')};

export const Pressed: Story = {play: context => pressFirst(context, 'link')};

export const Focused: Story = {play: focusByKeyboard};
