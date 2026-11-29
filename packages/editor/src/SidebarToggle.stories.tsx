import type {Meta, StoryObj} from '@storybook/react-vite';

import {SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarControlStory} from '#/sidebarControl.fixture.tsx';
import {SidebarToggle} from '#/SidebarToggle.tsx';

const meta = {
  title: 'Editor/SidebarToggle',
  component: SidebarToggle,
  parameters: {controls: {disable: true}},
  render: () => (
    <SidebarControlStory>
      <header data-page-bar>
        <SidebarToggle />
      </header>
      <nav id={SIDEBAR_CHROME.sidebarId} aria-label="Your notebooks" />
    </SidebarControlStory>
  )
} satisfies Meta<typeof SidebarToggle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
