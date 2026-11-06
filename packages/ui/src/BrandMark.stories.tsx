import type {Meta, StoryObj} from '@storybook/react-vite';

import {BrandMark} from '#/BrandMark.tsx';
import {Row} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  component: BrandMark,
  args: {size: 28},
  parameters: {controls: {include: ['size']}},
  render: args => (
    <Row>
      <BrandMark {...args} />
      <span className={css({fontFamily: 'heading'})}>Typerion</span>
      <BrandMark size={64} />
    </Row>
  )
} satisfies Meta<typeof BrandMark>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Beside the wordmark that names it, as the page's bar shows it, and at a title's size. */
export const Default: Story = {};
