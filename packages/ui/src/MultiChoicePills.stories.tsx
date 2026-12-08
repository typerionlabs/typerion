import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import type {PillOption} from '#/ChoicePills.tsx';
import {MultiChoicePills} from '#/MultiChoicePills.tsx';
import {LONG_PILL_OPTIONS} from '#/pills.fixture.ts';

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
  title: 'UI/MultiChoicePills',
  component: MultiChoicePills,
  args: {label: 'Planet', options: PLANETS, value: ['mercury'], onChange: () => undefined},
  render: args => <MultiplePicks label={args.label} options={args.options} />,
  parameters: {controls: {include: ['label']}}
} satisfies Meta<typeof MultiChoicePills>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Each pill turns on and off by itself. */
export const Multiple: Story = {name: 'Default'};

/** A series' color beside its words, ringed so it shows on a picked pill too. */
export const Swatches: Story = {args: {label: 'Gases', options: SERIES}};

export const LongLabels: Story = {
  args: {label: 'What are you seeing right now?', options: LONG_PILL_OPTIONS},
  decorators: [
    Story => (
      <div style={{width: 280, maxWidth: '100%'}}>
        <Story />
      </div>
    )
  ]
};

/*
 * Helpers.
 */

function MultiplePicks({label, options}: {label: string; options: readonly PillOption[]}) {
  const [picks, setPicks] = useState<readonly string[]>([options[0]?.value ?? '']);
  return <MultiChoicePills label={label} options={options} value={picks} onChange={setPicks} />;
}
