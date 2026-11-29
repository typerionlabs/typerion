import type {Meta, StoryObj} from '@storybook/react-vite';

import * as deferredGlyphs from '#/deferredGlyphs.tsx';
import * as controlGlyphs from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import * as socialGlyphs from '#/socialGlyphs.tsx';
import {Example, Row} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const glyphs = {...controlGlyphs, ...deferredGlyphs, ...socialGlyphs};
const GLYPH_ENTRIES = Object.entries(glyphs).toSorted(([left], [right]) => left.localeCompare(right));

const meta = {
  title: 'UI/Icon',
  component: Icon,
  args: {glyph: glyphs.settingsGlyph, size: 'md'},
  argTypes: {
    label: {control: 'text'},
    size: {control: 'inline-radio', options: ['xs', 'md', 'xl', 'label', 'text']}
  },
  parameters: {controls: {include: ['label', 'size']}}
} satisfies Meta<typeof Icon>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Beside the name its control already has, hidden from assistive technology. */
export const Decorative: Story = {};

/** Standing alone as an image with its own name. */
export const Labeled: Story = {
  args: {label: 'Settings'},
  render: args => (
    <Example label={args.label === undefined ? 'Decorative' : `Accessible name: ${args.label}`}>
      <Icon {...args} />
    </Example>
  )
};

export const Sizes: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <Example label="Extra small">
        <Icon glyph={glyphs.settingsGlyph} size="xs" />
      </Example>
      <Example label="Medium">
        <Icon glyph={glyphs.settingsGlyph} size="md" />
      </Example>
      <Example label="Extra large">
        <Icon glyph={glyphs.settingsGlyph} size="xl" />
      </Example>
      <Example label="Control label">
        <span className={css({fontSize: 'control'})}>
          <Icon glyph={glyphs.settingsGlyph} size="label" /> Settings
        </span>
      </Example>
      <Example label="Running text">
        <span>
          Open <Icon glyph={glyphs.settingsGlyph} size="text" /> settings to choose a theme.
        </span>
      </Example>
    </Row>
  )
};

/** Every glyph, each named by its export, so a port can be checked against its source by eye. */
export const Glyphs: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      {GLYPH_ENTRIES.map(([name, glyph]) => (
        <Example key={name} label={name}>
          <Icon glyph={glyph} size="xl" />
        </Example>
      ))}
    </Row>
  )
};
