import type {Meta, StoryObj} from '@storybook/react-vite';
import {expect, userEvent, within} from 'storybook/test';

import {SettingsCorner} from '#/SettingsCorner.tsx';
import {AppStoryHost} from '#/storybook.fixture.tsx';

const meta = {
  title: 'Editor/SettingsCorner',
  component: SettingsCorner,
  parameters: {controls: {disable: true}},
  render: () => <AppStoryHost>{() => <SettingsCorner />}</AppStoryHost>
} satisfies Meta<typeof SettingsCorner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Open: Story = {
  play: async ({canvasElement}) => {
    await userEvent.click(within(canvasElement).getByRole('button', {name: 'Settings'}));
    await expect(within(document.body).getByRole('menuitem', {name: 'Keyboard shortcuts'})).toBeVisible();
  }
};
