import type {Meta, StoryObj} from '@storybook/react-vite';

import {SidebarPendingRows} from '#/SidebarPendingRows.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'Editor/SidebarPendingRows',
  component: SidebarPendingRows,
  parameters: {controls: {include: ['count']}},
  args: {count: 3},
  decorators: [
    Story => (
      <main className={css({width: 'sidebar', maxWidth: 'fill'})}>
        <Story />
      </main>
    )
  ]
} satisfies Meta<typeof SidebarPendingRows>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
