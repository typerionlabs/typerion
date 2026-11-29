import type {Meta, StoryObj} from '@storybook/react-vite';

import {BrandMark} from '#/BrandMark.tsx';
import {Example, Row} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/BrandMark',
  component: BrandMark,
  args: {size: 28},
  parameters: {controls: {include: ['size']}}
} satisfies Meta<typeof BrandMark>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Sizes: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <Example label="Navigation (28 px)">
        <BrandMark size={28} />
      </Example>
      <Example label="Title (64 px)">
        <BrandMark size={64} />
      </Example>
    </Row>
  )
};
