import type {Meta, StoryObj} from '@storybook/react-vite';

import {LinkProvider} from '#/LinkProvider.tsx';
import {NewTabLink} from '#/NewTabLink.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/NewTabLink',
  component: NewTabLink,
  args: {href: 'https://example.com', children: 'Guide', variant: 'text', placement: 'inline'},
  argTypes: {
    children: {control: 'text'},
    variant: {control: 'inline-radio', options: ['text', 'prose']},
    placement: {control: 'inline-radio', options: ['inline', 'standalone']}
  },
  parameters: {controls: {include: ['children', 'variant', 'placement']}}
} satisfies Meta<typeof NewTabLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NewTab: Story = {name: 'New tab'};

/** Copying keeps the plain address. Following the link adds the visit fragment. */
export const PreparedDestination: Story = {
  name: 'Prepared destination',
  args: {href: 'https://example.com', children: 'Example site'},
  render: args => (
    <LinkProvider
      navigate={href => window.location.assign(href)}
      prepareHref={href => `${href}#visit=storybook`}
    >
      <NewTabLink {...args} />
    </LinkProvider>
  )
};
