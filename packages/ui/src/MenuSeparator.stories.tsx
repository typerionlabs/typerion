import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {Menu, MenuItem, MenuSeparator, MenuTrigger} from '#/Menu.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';

const meta = {
  title: 'UI/MenuSeparator',
  component: MenuSeparator,
  parameters: {controls: {disable: true}},
  render: () => (
    <MenuTrigger>
      <Button>Actions</Button>
      <Menu>
        <MenuItem>Duplicate</MenuItem>
        <MenuSeparator />
        <MenuItem tone="danger">Delete</MenuItem>
      </Menu>
    </MenuTrigger>
  ),
  play: context => clickFirst(context, 'button')
} satisfies Meta<typeof MenuSeparator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
