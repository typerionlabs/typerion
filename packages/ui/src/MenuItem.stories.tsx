import type {Meta, StoryObj} from '@storybook/react-vite';
import {userEvent, within} from 'storybook/test';

import {Button} from '#/Button.tsx';
import {newTabGlyph} from '#/deferredGlyphs.tsx';
import {fileOtherGlyph} from '#/glyphs.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';
import {clickFirst, openByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const LONG_LABEL = 'milo-whose-handle-runs-on-without-a-single-space-to-break-at';

const meta = {
  title: 'UI/MenuItem',
  component: MenuItem,
  args: {children: 'Open in a new tab', icon: fileOtherGlyph, iconEnd: newTabGlyph, labelOverflow: 'wraps'},
  argTypes: {
    isDisabled: {control: 'boolean'},
    labelOverflow: {control: 'inline-radio', options: ['wraps', 'truncates']}
  },
  parameters: {controls: {include: ['children', 'isDisabled', 'labelOverflow']}},
  render: args => (
    <MenuTrigger>
      <Button>Actions</Button>
      <Menu>
        {args.labelOverflow === 'truncates' ? (
          <MenuItem {...args} labelOverflow="truncates" />
        ) : (
          <MenuItem {...args} labelOverflow="wraps" />
        )}
      </Menu>
    </MenuTrigger>
  ),
  play: context => clickFirst(context, 'button')
} satisfies Meta<typeof MenuItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Hovered: Story = {
  play: async context => {
    await clickFirst(context, 'button');
    await userEvent.hover(within(document.body).getByRole('menuitem'));
  }
};
export const Focused: Story = {play: openByKeyboard};
export const Disabled: Story = {args: {isDisabled: true}};
export const Danger: Story = {
  args: {children: 'Delete', tone: 'danger', icon: undefined, iconEnd: undefined}
};
export const LongLabel: Story = {
  name: 'Long label',
  args: {children: LONG_LABEL, icon: undefined, iconEnd: undefined}
};
export const WithShortcut: Story = {
  name: 'With shortcut',
  args: {children: 'Keyboard shortcuts', shortcut: '?', iconEnd: undefined}
};
