import type {Meta, StoryObj} from '@storybook/react-vite';

import {MenuSection} from '#/Menu.tsx';
import {MenuSectionHost, SECTION_ITEMS} from '#/MenuSection.fixture.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';

const meta = {
  title: 'UI/MenuSection',
  component: MenuSection,
  args: {
    title: 'Show',
    children: SECTION_ITEMS
  },
  argTypes: {title: {control: 'text'}},
  parameters: {controls: {include: ['title']}},
  render: args => (
    <MenuSectionHost>
      <MenuSection {...args} />
    </MenuSectionHost>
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
