import type {Meta, StoryObj} from '@storybook/react-vite';

import {settingsGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';

/*
 * Constants.
 */

const meta = {
  component: Icon,
  args: {glyph: settingsGlyph},
  parameters: {controls: {include: ['label']}}
} satisfies Meta<typeof Icon>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Beside the name its control already has, hidden from assistive technology. */
export const Decorative: Story = {};

/** Standing alone as an image with its own name. */
export const Labelled: Story = {args: {label: 'Settings'}};
