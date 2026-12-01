import type {Meta, StoryObj} from '@storybook/react-vite';

import {ButtonLink} from '#/ButtonLink.tsx';
import {externalLinkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {Example, focusByKeyboard, hoverFirst, pressFirst, Row} from '#/storybook.fixture.tsx';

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

export const Outbound: Story = {
  args: {href: 'https://app.example.test'},
  parameters: {controls: {include: ['variant', 'size']}},
  render: args => (
    <ButtonLink {...args}>
      Open app
      <Icon glyph={externalLinkGlyph} size="text" />
    </ButtonLink>
  )
};

/** Every look at both sizes. */
export const Looks: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <Example label="Primary, medium">
        <ButtonLink href="#new" variant="primary">
          New notebook
        </ButtonLink>
      </Example>
      <Example label="Secondary, medium">
        <ButtonLink href="#guide" variant="secondary">
          Guide
        </ButtonLink>
      </Example>
      <Example label="Quiet, medium">
        <ButtonLink href="#home" variant="quiet">
          Home
        </ButtonLink>
      </Example>
      <Example label="Primary, small">
        <ButtonLink href="#new" variant="primary" size="sm">
          New
        </ButtonLink>
      </Example>
      <Example label="Secondary, small">
        <ButtonLink href="#guide" variant="secondary" size="sm">
          Guide
        </ButtonLink>
      </Example>
    </Row>
  )
};

export const Hovered: Story = {play: context => hoverFirst(context, 'link')};

export const Pressed: Story = {play: context => pressFirst(context, 'link')};

export const Focused: Story = {play: focusByKeyboard};
