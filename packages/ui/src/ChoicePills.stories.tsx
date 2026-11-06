import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {ChoicePills} from '#/ChoicePills.tsx';
import type {PillOption} from '#/ChoicePills.tsx';
import {focusByKeyboard, hoverFirst} from '#/storybook.fixture.tsx';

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

export const Hovered: Story = {play: context => hoverFirst(context, 'radio')};

/** The picked pill takes the keyboard's ring, and the arrow keys move the pick. */
export const Focused: Story = {play: focusByKeyboard};

/*
 * Helpers.
 */

/** One pick, kept, so picking in a story shows. */
function SinglePicks({label}: {label: string}) {
  const [planet, setPlanet] = useState('earth');
  return (
    <ChoicePills selectionMode="single" label={label} options={PLANETS} value={planet} onChange={setPlanet} />
  );
}

function MultiplePicks({label, options}: {label: string; options: readonly PillOption[]}) {
  const [picks, setPicks] = useState<readonly string[]>([options[0]?.value ?? '']);
  return (
    <ChoicePills selectionMode="multiple" label={label} options={options} value={picks} onChange={setPicks} />
  );
}
