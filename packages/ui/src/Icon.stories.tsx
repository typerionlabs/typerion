import type {Meta, StoryObj} from '@storybook/react-vite';

import {settingsGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {Row} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  component: Icon,
  args: {glyph: settingsGlyph, size: 'md'},
  argTypes: {size: {control: 'inline-radio', options: ['xs', 'md', 'xl', 'label', 'text']}},
  parameters: {controls: {include: ['label', 'size']}}
} satisfies Meta<typeof Icon>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Beside the name its control already has, hidden from assistive technology. */
export const Decorative: Story = {};

/** Standing alone as an image with its own name. */
export const Labelled: Story = {args: {label: 'Settings'}};

export const Sizes: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <Icon glyph={settingsGlyph} size="xs" />
      <Icon glyph={settingsGlyph} size="md" />
      <Icon glyph={settingsGlyph} size="xl" />
      <span className={css({fontSize: 'control'})}>
        <Icon glyph={settingsGlyph} size="label" /> Settings
      </span>
      <span>
        Open <Icon glyph={settingsGlyph} size="text" /> settings to choose a theme.
      </span>
    </Row>
  )
};
