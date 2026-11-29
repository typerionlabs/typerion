import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {Menu, MenuItem, MenuSection, MenuTrigger} from '#/Menu.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';

const meta = {
  title: 'UI/MenuSection',
  component: MenuSection,
  args: {
    title: 'Show',
    children: [
      <MenuItem key="code" id="code">
        Code
      </MenuItem>,
      <MenuItem key="output" id="output">
        Output
      </MenuItem>
    ]
  },
  argTypes: {title: {control: 'text'}},
  parameters: {controls: {include: ['title']}},
  render: args => (
    <MenuTrigger>
      <Button>View</Button>
      <Menu>
        <MenuSection {...args} />
      </Menu>
    </MenuTrigger>
  ),
  play: context => clickFirst(context, 'button')
} satisfies Meta<typeof MenuSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const WithoutHeading: Story = {
  name: 'Without heading',
  args: {title: undefined, 'aria-label': 'Show'}
};
export const SingleSelection: Story = {
  name: 'Single selection',
  args: {selectionMode: 'single', defaultSelectedKeys: ['code']}
};
export const MultipleSelection: Story = {
  name: 'Multiple selection',
  args: {selectionMode: 'multiple', defaultSelectedKeys: ['code', 'output']}
};
