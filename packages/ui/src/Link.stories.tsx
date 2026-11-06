import type {Meta, StoryObj} from '@storybook/react-vite';

import {Link} from '#/Link.tsx';
import {focusByKeyboard, hoverFirst} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  component: Link,
  args: {href: '#notebooks', children: 'Your notebooks', variant: 'text'},
  argTypes: {variant: {control: 'inline-radio', options: ['text', 'prose']}},
  parameters: {controls: {include: ['children', 'variant']}}
} satisfies Meta<typeof Link>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A link on a line of its own, and one in running text, which keeps its underline. */
export const Looks: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <>
      <p>
        <Link href="#notebooks" variant="text">
          Your notebooks
        </Link>
      </p>
      <p>
        The{' '}
        <Link href="#guide" variant="prose">
          guide
        </Link>{' '}
        says how to write one.
      </p>
    </>
  )
};

export const Hovered: Story = {play: context => hoverFirst(context, 'link')};

export const Focused: Story = {play: focusByKeyboard};
