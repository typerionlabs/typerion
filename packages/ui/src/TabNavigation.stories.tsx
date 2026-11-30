import type {Meta, StoryObj} from '@storybook/react-vite';
import {userEvent, within} from 'storybook/test';

import {focusByKeyboard} from '#/storybook.fixture.tsx';
import {TabNavigation} from '#/TabNavigation.tsx';

const meta = {
  title: 'UI/TabNavigation',
  component: TabNavigation,
  args: {
    label: 'Notebook workflow',
    currentHref: '/files',
    links: [
      {href: '/files', label: 'Write a file'},
      {href: '/account', label: 'Connect your account'}
    ]
  },
  argTypes: {currentHref: {control: 'select', options: ['/files', '/account']}},
  parameters: {controls: {include: ['label', 'currentHref']}}
} satisfies Meta<typeof TabNavigation>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Account: Story = {args: {currentHref: '/account'}};

export const Hovered: Story = {
  play: async ({canvasElement}) => {
    await userEvent.hover(within(canvasElement).getByRole('link', {name: 'Connect your account'}));
  }
};

export const Focused: Story = {play: focusByKeyboard};
