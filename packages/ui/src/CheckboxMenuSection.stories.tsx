import type {Meta, StoryObj} from '@storybook/react-vite';

import {CheckboxMenuSection} from '#/CheckboxMenuSection.tsx';
import {MenuSectionHost, SECTION_ITEMS} from '#/MenuSection.fixture.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';

const meta = {
  title: 'UI/CheckboxMenuSection',
  component: CheckboxMenuSection,
  args: {
    title: 'Show',
    defaultSelectedKeys: ['code', 'output'],
    children: SECTION_ITEMS
  },
  parameters: {controls: {include: ['title']}},
  render: args => (
    <MenuSectionHost>
      <CheckboxMenuSection {...args} />
    </MenuSectionHost>
  ),
  play: context => clickFirst(context, 'button')
} satisfies Meta<typeof CheckboxMenuSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Selected: Story = {};
