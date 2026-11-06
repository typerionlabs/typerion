import type {Meta, StoryObj} from '@storybook/react-vite';
import {userEvent} from 'storybook/test';

import {Button} from '#/Button.tsx';
import {closeGlyph, newTabGlyph, settingsGlyph} from '#/glyphs.tsx';
import {Menu, MenuItem, MenuSection, MenuSeparator, MenuTrigger} from '#/Menu.tsx';
import {clickFirst, focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  component: Menu,
  parameters: {controls: {disable: true}},
  render: () => (
    <MenuTrigger>
      <Button>Cell</Button>
      <Menu>
        <MenuItem icon={settingsGlyph}>Settings</MenuItem>
        <MenuItem lead="icon-room">Duplicate</MenuItem>
        <MenuItem lead="icon-room" iconEnd={newTabGlyph}>
          Open in a new tab
        </MenuItem>
        <MenuItem lead="icon-room" isDisabled>
          Move up
        </MenuItem>
        <MenuSeparator />
        <MenuSection title="Show" selectionMode="single" defaultSelectedKeys={['both']}>
          <MenuItem id="code">Code</MenuItem>
          <MenuItem id="output">Output</MenuItem>
          <MenuItem id="both">Both</MenuItem>
        </MenuSection>
        <MenuSeparator />
        <MenuItem icon={closeGlyph} tone="danger">
          Delete
        </MenuItem>
      </Menu>
    </MenuTrigger>
  )
} satisfies Meta<typeof Menu>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Opened by a press, with a row under the mouse tinted. */
export const Open: Story = {play: context => clickFirst(context, 'button')};

/** Opened from the keyboard, which rings the first row. */
export const OpenByKeyboard: Story = {
  play: async () => {
    await focusByKeyboard();
    await userEvent.keyboard('{Enter}');
  }
};
