import type {Meta, StoryObj} from '@storybook/react-vite';

import {Link} from '#/Link.tsx';
import {Example, focusByKeyboard, hoverFirst} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Link',
  component: Link,
  args: {href: '#notebooks', children: 'Your notebooks', variant: 'text', placement: 'inline'},
  argTypes: {
    children: {control: 'text'},
    variant: {control: 'inline-radio', options: ['text', 'prose']},
    placement: {control: 'inline-radio', options: ['inline', 'standalone']}
  },
  parameters: {controls: {include: ['children', 'variant', 'placement']}}
} satisfies Meta<typeof Link>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/**
 * A short line's link, one in running text, which keeps its underline, and a standalone one, the
 * page's action on a line of its own, a finger's reach on a touch screen.
 */
export const Looks: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <>
      <Example label="Text, inline">
        <p>
          <Link href="#notebooks" variant="text">
            Your notebooks
          </Link>
        </p>
      </Example>
      <Example label="Prose, inline">
        <p>
          The{' '}
          <Link href="#guide" variant="prose">
            guide
          </Link>{' '}
          says how to write one.
        </p>
      </Example>
      <Example label="Standalone">
        <p>
          <Link href="#case" placement="standalone">
            Case
          </Link>
        </p>
      </Example>
    </>
  )
};

export const Hovered: Story = {play: context => hoverFirst(context, 'link')};

export const Focused: Story = {play: focusByKeyboard};
