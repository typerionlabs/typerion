import type {Meta, StoryObj} from '@storybook/react-vite';

import {Link} from '#/Link.tsx';
import {LinkProvider} from '#/LinkProvider.tsx';
import {focusByKeyboard, hoverFirst} from '#/storybook.fixture.tsx';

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
    placement: {control: 'inline-radio', options: ['inline', 'standalone']},
    isNewTab: {control: 'boolean'}
  },
  parameters: {controls: {include: ['children', 'variant', 'placement', 'isNewTab']}}
} satisfies Meta<typeof Link>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const NewTab: Story = {
  name: 'New tab',
  args: {href: 'https://example.com', children: 'Guide', isNewTab: true}
};

/** Copying keeps the plain address. Following the link adds the visit fragment. */
export const PreparedDestination: Story = {
  name: 'Prepared destination',
  args: {href: 'https://example.com', children: 'Example site', isNewTab: true},
  render: args => (
    <LinkProvider
      navigate={href => window.location.assign(href)}
      prepareHref={href => `${href}#visit=storybook`}
    >
      <Link {...args} />
    </LinkProvider>
  )
};

/**
 * A short line's link, one in running text, which keeps its underline, and a standalone one, the
 * page's action on a line of its own, a finger's reach on a touch screen.
 */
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
      <p>
        <Link href="#case" placement="standalone">
          Case
        </Link>
      </p>
    </>
  )
};

export const Hovered: Story = {play: context => hoverFirst(context, 'link')};

export const Focused: Story = {play: focusByKeyboard};
