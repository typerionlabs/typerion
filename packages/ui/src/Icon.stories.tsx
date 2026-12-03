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

export const CapAligned: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <Row>
      <span className={css({display: 'flex', alignItems: 'baseline', gap: 'control.gap', fontSize: 'row'})}>
        <Icon glyph={glyphs.cloudGlyph} size="xs" alignment="cap" /> You
      </span>
      <span
        className={css({display: 'flex', alignItems: 'baseline', gap: 'row.gap', fontSize: 'row.heading'})}
      >
        <Icon glyph={glyphs.cloudGlyph} size="label" alignment="cap" /> Cloud
      </span>
      <span
        className={css({display: 'flex', alignItems: 'baseline', gap: 'row.gap', fontSize: 'row.heading'})}
      >
        <Icon glyph={glyphs.windowGlyph} size="label" alignment="cap" /> Browser
      </span>
    </Row>
  )
};

/** Every glyph at its native size, with its export name below. */
export const Glyphs: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, token(sizes.menu)), token(sizes.menu)))',
        gap: 'control.inline'
      })}
    >
      {GLYPH_ENTRIES.map(([name, glyph]) => (
        <figure
          key={name}
          className={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 'control.gap',
            minWidth: 'none',
            margin: 'none'
          })}
        >
          <Icon glyph={glyph} size="md" />
          <figcaption
            title={name}
            className={css({
              width: 'fill',
              height: 'icon',
              lineHeight: 'control',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              textAlign: 'center',
              fontSize: 'hint',
              color: 'text.muted'
            })}
          >
            {name}
          </figcaption>
        </figure>
      ))}
    </div>
  )
};
