import type {Meta, StoryObj} from '@storybook/react-vite';

import {Card} from '#/Card.tsx';
import {CardGrid} from '#/CardGrid.tsx';
import {focusByKeyboard, hoverFirst, pressFirst} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  component: Card,
  args: {
    href: '#charts',
    title: 'Charts',
    description: 'One pick across chart libraries and languages, with zoom, pan and 3D.'
  },
  parameters: {controls: {include: ['title', 'description']}},
  render: args => (
    <CardGrid label="Examples">
      <Card {...args} preview={<Preview />} />
      <Card
        href="#text-cells"
        title="Text cells"
        description="What a text cell can write, with working examples."
        preview={<Preview />}
      />
      <Card href="#constants" title="Mathematical constants" />
    </CardGrid>
  )
} satisfies Meta<typeof Card>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pressed: Story = {play: context => pressFirst(context, 'link')};

export const Hovered: Story = {play: context => hoverFirst(context, 'link')};

export const Focused: Story = {play: focusByKeyboard};

/*
 * Components.
 */

/** Stands in for a recorded preview image, at the size every preview is recorded at, with nothing drawn. */
function Preview() {
  return <img alt="" width={1200} height={630} />;
}
