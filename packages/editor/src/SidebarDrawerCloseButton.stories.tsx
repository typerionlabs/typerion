import type {Meta, StoryObj} from '@storybook/react-vite';
import {userEvent, within} from 'storybook/test';

import {SidebarBrand} from '#/SidebarBrand.tsx';
import {SidebarControlStory} from '#/sidebarControl.fixture.tsx';
import {SidebarDrawerCloseButton} from '#/SidebarDrawerCloseButton.tsx';
import {brandRow} from '#/sidebarStyles.ts';

const meta = {
  title: 'Editor/SidebarDrawerCloseButton',
  component: SidebarDrawerCloseButton,
  parameters: {controls: {disable: true}},
  render: () => (
    <SidebarControlStory mode="drawer">
      <nav aria-label="Your notebooks">
        <div className={brandRow}>
          <SidebarDrawerCloseButton />
          <SidebarBrand />
        </div>
      </nav>
    </SidebarControlStory>
  )
} satisfies Meta<typeof SidebarDrawerCloseButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({canvasElement}) => {
    await userEvent.click(within(canvasElement).getByRole('button', {name: 'Show sidebar'}));
  }
};
