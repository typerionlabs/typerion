import type {Meta, StoryObj} from '@storybook/react-vite';

import {SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarBrand} from '#/SidebarBrand.tsx';
import {SidebarColumnToggle} from '#/SidebarColumnToggle.tsx';
import {SidebarControlStory} from '#/sidebarControl.fixture.tsx';
import {brandRow} from '#/sidebarStyles.ts';

const meta = {
  title: 'Editor/SidebarColumnToggle',
  component: SidebarColumnToggle,
  parameters: {controls: {disable: true}},
  render: () => (
    <SidebarControlStory sidebarDefault="open">
      <nav id={SIDEBAR_CHROME.sidebarId} aria-label="Your notebooks">
        <div className={brandRow}>
          <SidebarColumnToggle />
          <SidebarBrand />
        </div>
      </nav>
    </SidebarControlStory>
  )
} satisfies Meta<typeof SidebarColumnToggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
