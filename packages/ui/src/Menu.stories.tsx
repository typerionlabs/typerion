import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {arrowUpGlyph, copyGlyph, deleteGlyph, settingsGlyph} from '#/deferredGlyphs.tsx';
import {externalLinkGlyph, fileOtherGlyph} from '#/glyphs.tsx';
import {Menu, MenuItem, MenuSection, MenuSeparator, MenuTrigger} from '#/Menu.tsx';
import {clickFirst, openByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Menu',
  component: Menu,
  parameters: {controls: {disable: true}},
  render: () => (
    <MenuTrigger>
      <Button>Cell</Button>
      <Menu>
        <MenuItem icon={settingsGlyph}>Settings</MenuItem>
        <MenuItem icon={copyGlyph}>Duplicate</MenuItem>
        <MenuItem icon={fileOtherGlyph} iconEnd={externalLinkGlyph}>
          Open in a new tab
        </MenuItem>
        <MenuItem icon={arrowUpGlyph} isDisabled>
          Move up
        </MenuItem>
        <MenuSeparator />
        <MenuSection title="More">
          <MenuItem id="settings" icon={settingsGlyph}>
            Preferences
          </MenuItem>
        </MenuSection>
        <MenuSeparator />
        <MenuItem icon={deleteGlyph} tone="danger">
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
export const OpenByKeyboard: Story = {name: 'Open by keyboard', play: openByKeyboard};
