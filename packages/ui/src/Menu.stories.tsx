import type {Meta, StoryObj} from '@storybook/react-vite';
import {userEvent, within} from 'storybook/test';

import {Button} from '#/Button.tsx';
import {
  arrowUpGlyph,
  codeGlyph,
  copyGlyph,
  deleteGlyph,
  fileOtherGlyph,
  newTabGlyph,
  outputGlyph,
  previewGlyph,
  settingsGlyph
} from '#/glyphs.tsx';
import {Menu, MenuItem, MenuSection, MenuSeparator, MenuTrigger} from '#/Menu.tsx';
import {clickFirst, openByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const LONG_LABEL = 'milo-whose-handle-runs-on-without-a-single-space-to-break-at';

const meta = {
  component: Menu,
  parameters: {controls: {disable: true}},
  render: () => (
    <MenuTrigger>
      <Button>Cell</Button>
      <Menu>
        <MenuItem icon={settingsGlyph}>Settings</MenuItem>
        <MenuItem icon={copyGlyph}>Duplicate</MenuItem>
        <MenuItem icon={fileOtherGlyph} iconEnd={newTabGlyph}>
          Open in a new tab
        </MenuItem>
        <MenuItem icon={arrowUpGlyph} isDisabled>
          Move up
        </MenuItem>
        <MenuSeparator />
        <MenuSection title="Show" selectionMode="single" defaultSelectedKeys={['both']}>
          <MenuItem id="code" icon={codeGlyph}>
            Code
          </MenuItem>
          <MenuItem id="output" icon={outputGlyph}>
            Output
          </MenuItem>
          <MenuItem id="both" icon={previewGlyph}>
            Both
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
export const OpenByKeyboard: Story = {play: openByKeyboard};

/** The trailing arrow takes the row's ink only while that row is active. */
export const TrailingIconHovered: Story = {
  play: async context => {
    await clickFirst(context, 'button');
    await userEvent.hover(within(document.body).getByRole('menuitem', {name: 'Open in a new tab'}));
  }
};

/** A label with no break in it, such as a username: wrapped in full, or cut to one line. */
export const LongLabel: StoryObj<{labelOverflow: 'wraps' | 'truncates'}> = {
  args: {labelOverflow: 'wraps'},
  argTypes: {labelOverflow: {control: 'inline-radio', options: ['wraps', 'truncates']}},
  parameters: {controls: {disable: false, include: ['labelOverflow']}},
  render: ({labelOverflow}) => (
    <MenuTrigger>
      <Button>Account</Button>
      <Menu>
        {labelOverflow === 'truncates' ? (
          <MenuItem labelOverflow="truncates">{LONG_LABEL}</MenuItem>
        ) : (
          <MenuItem labelOverflow="wraps">{LONG_LABEL}</MenuItem>
        )}
        <MenuItem>Sign out</MenuItem>
      </Menu>
    </MenuTrigger>
  ),
  play: context => clickFirst(context, 'button')
};
