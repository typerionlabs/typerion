import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {ChoicePills} from '#/ChoicePills.tsx';
import type {PillOption} from '#/ChoicePills.tsx';
import {pauseGlyph, playGlyph, restartGlyph} from '#/glyphs.tsx';
import {focusByKeyboard, hoverFirst, pressFirst} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const PLANETS: readonly PillOption[] = [
  {value: 'mercury', label: 'Mercury'},
  {value: 'venus', label: 'Venus'},
  {value: 'earth', label: 'Earth'},
  {value: 'mars', label: 'Mars'}
];

/** Series colors, as a chart draws them beside each pill. */
const SERIES: readonly PillOption[] = [
  {value: 'co2', label: 'CO₂', swatch: '#1f77b4'},
  {value: 'ch4', label: 'Methane', swatch: '#ff7f0e'},
  {value: 'n2o', label: 'Nitrous oxide', swatch: '#2ca02c'}
];

/** An icon before each option's words, as an author may give one. */
const TRANSPORT: readonly PillOption[] = [
  {value: 'play', label: 'Play', icon: playGlyph},
  {value: 'pause', label: 'Pause', icon: pauseGlyph},
  {value: 'restart', label: 'Restart', icon: restartGlyph}
];

const meta = {
  component: SinglePicks,
  args: {label: 'Planet'},
  parameters: {controls: {include: ['label']}}
} satisfies Meta<typeof SinglePicks>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Single: Story = {};

/** Each pill turns on and off by itself. */
export const Multiple: Story = {render: args => <MultiplePicks label={args.label} options={PLANETS} />};

/** A series' color beside its words, ringed so it shows on a picked pill too. */
export const Swatches: Story = {
  args: {label: 'Gases'},
  render: args => <MultiplePicks label={args.label} options={SERIES} />
};

/** An icon before each option's words, hidden from assistive technology, since the words name it. */
export const Icons: Story = {
  args: {label: 'Clock'},
  render: args => <SinglePicks label={args.label} options={TRANSPORT} />
};

/** Showing a recorded pick that can't change, with no handler. */
export const Disabled: Story = {
  render: args => (
    <ChoicePills selectionMode="single" label={args.label} options={PLANETS} value="venus" isDisabled />
  )
};

export const Hovered: Story = {play: context => hoverFirst(context, 'radio')};

export const Pressed: Story = {play: context => pressFirst(context, 'radio')};

/** The picked pill takes the keyboard's ring, and the arrow keys move the pick. */
export const Focused: Story = {play: focusByKeyboard};

/*
 * Helpers.
 */

/** One pick, kept, so picking in a story shows. */
function SinglePicks({label, options = PLANETS}: {label: string; options?: readonly PillOption[]}) {
  const [pick, setPick] = useState(options.at(-2)?.value ?? '');
  return (
    <ChoicePills selectionMode="single" label={label} options={options} value={pick} onChange={setPick} />
  );
}

function MultiplePicks({label, options}: {label: string; options: readonly PillOption[]}) {
  const [picks, setPicks] = useState<readonly string[]>([options[0]?.value ?? '']);
  return (
    <ChoicePills selectionMode="multiple" label={label} options={options} value={picks} onChange={setPicks} />
  );
}
