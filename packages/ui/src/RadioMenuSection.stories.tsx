import type {Meta, StoryObj} from '@storybook/react-vite';

import {MenuSectionHost, SECTION_ITEMS} from '#/MenuSection.fixture.tsx';
import {RadioMenuSection} from '#/RadioMenuSection.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';

const meta = {
  title: 'UI/RadioMenuSection',
  component: RadioMenuSection,
  args: {
    title: 'Show',
    defaultSelectedKeys: ['code'],
    children: SECTION_ITEMS
  },
  parameters: {controls: {include: ['title']}},
  render: args => (
    <MenuSectionHost>
      <RadioMenuSection {...args} />
    </MenuSectionHost>
  ),
  play: context => clickFirst(context, 'button')
} satisfies Meta<typeof RadioMenuSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Selected: Story = {};
