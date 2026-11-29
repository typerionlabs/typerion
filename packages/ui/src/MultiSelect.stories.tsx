import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {OPTION_LIST_AXE_CONFIG} from '#/multiSelect.fixture.ts';
import {MultiSelect} from '#/MultiSelect.tsx';
import type {MultiSelectProps} from '#/MultiSelect.tsx';
import type {MultiSelection, MultiSelectOption} from '#/multiSelection.ts';
import {clickFirst, openByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

/** Series colors, as a chart draws them beside each option. */
const GASES: readonly MultiSelectOption[] = [
  {value: 'co2', label: 'CO₂', swatch: '#1f77b4'},
  {value: 'ch4', label: 'Methane', swatch: '#ff7f0e'},
  {value: 'n2o', label: 'Nitrous oxide', swatch: '#2ca02c'},
  {value: 'sf6', label: 'Sulfur hexafluoride', swatch: '#d62728'}
];

const STARS: readonly MultiSelectOption[] = Array.from({length: 100_000}, (_, index) => ({
  value: `star-${index}`,
  label: `Star ${index + 1}`
}));

const meta = {
  title: 'UI/MultiSelect',
  component: MultiSelect,
  args: {
    label: 'Gases',
    options: GASES,
    selected: 'all',
    onChange: () => undefined,
    isDisabled: false,
    maxPills: 10
  },
  argTypes: {
    isDisabled: {control: 'boolean'},
    maxPills: {control: 'inline-radio', options: [1, 10]}
  },
  parameters: {
    controls: {include: ['label', 'isDisabled', 'maxPills']},
    a11y: {config: OPTION_LIST_AXE_CONFIG}
  },
  render: args => <KeptSelection {...args} />
} satisfies Meta<typeof MultiSelect>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A few options, each a pill. */
export const Few: Story = {};

/** Faded, so it reads as unavailable on a touch screen too. */
export const Disabled: Story = {args: {isDisabled: true}};

/** More options than pills could show, behind a button that names the selection. */
export const Many: Story = {
  args: {label: 'Stars', options: STARS, selected: ['star-0', 'star-41']},
  argTypes: {maxPills: {table: {disable: true}}}
};

/** Only its button fades, so it reads as unavailable on a touch screen too, and its name stays legible. */
export const ManyDisabled: Story = {...Many, name: 'Many disabled', args: {...Many.args, isDisabled: true}};

/** Opened by a press, with a search above rows drawn only while in view. */
export const Open: Story = {...Many, play: context => clickFirst(context, 'button')};

/** Opened from the keyboard, with focus in the search, whose arrow keys move through the rows. */
export const OpenByKeyboard: Story = {name: 'Open by keyboard', ...Many, play: openByKeyboard};

/*
 * Helpers.
 */

/** The selection, kept, so picking in a story shows. */
function KeptSelection({selected, ...props}: MultiSelectProps) {
  const [shownSelection, setShownSelection] = useState<MultiSelection>(selected);
  return <MultiSelect {...props} selected={shownSelection} onChange={setShownSelection} />;
}
