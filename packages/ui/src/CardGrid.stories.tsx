import type {Meta, StoryObj} from '@storybook/react-vite';

import {Card} from '#/Card.tsx';
import {CardGrid} from '#/CardGrid.tsx';

const meta = {
  title: 'UI/CardGrid',
  component: CardGrid,
  args: {label: 'Examples', children: undefined},
  parameters: {controls: {include: ['label']}},
  render: args => (
    <CardGrid {...args}>
      <Card
        href="#charts"
        title="Charts"
        description="One pick across chart libraries and languages, with zoom, pan and 3D."
        preview={<img alt="" width={1200} height={630} />}
      />
      <Card
        href="#text-cells"
        title="Text cells"
        description="What a text cell can write, with working examples."
        preview={<img alt="" width={1200} height={630} />}
      />
      <Card href="#constants" title="Mathematical constants" />
    </CardGrid>
  )
} satisfies Meta<typeof CardGrid>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
