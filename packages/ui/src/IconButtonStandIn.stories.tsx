import type {Meta, StoryObj} from '@storybook/react-vite';

import {moreHorizontalGlyph} from '#/deferredGlyphs.tsx';
import {IconButtonStandIn} from '#/IconButtonStandIn.tsx';

const meta = {
  title: 'UI/IconButtonStandIn',
  component: IconButtonStandIn,
  args: {
    id: 'notebook-menu-stand-in',
    earlyAction: '/drafts/sample/edit',
    label: 'More for Notebook',
    glyph: moreHorizontalGlyph,
    variant: 'quiet',
    size: 'sm'
  },
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof IconButtonStandIn>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
