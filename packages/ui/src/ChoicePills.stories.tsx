import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {ChoicePills} from '#/ChoicePills.tsx';
import type {PillOption} from '#/ChoicePills.tsx';
import {pauseGlyph, playGlyph, restartGlyph} from '#/glyphs.tsx';
import {LONG_PILL_OPTIONS} from '#/pills.fixture.ts';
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

/** An icon before each option's words, as an author may give one. */
const TRANSPORT: readonly PillOption[] = [
  {value: 'play', label: 'Play', icon: playGlyph},
  {value: 'pause', label: 'Pause', icon: pauseGlyph},
  {value: 'restart', label: 'Restart', icon: restartGlyph}
];

const meta = {
  title: 'UI/ChoicePills',
  component: ChoicePills,
  args: {label: 'Planet', options: PLANETS, value: 'earth', onChange: () => undefined},
  render: args => <SinglePicks label={args.label} options={args.options} />,
  parameters: {controls: {include: ['label']}}
} satisfies Meta<typeof ChoicePills>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Single: Story = {name: 'Default'};

/** An icon before each option's words, hidden from assistive technology, since the words name it. */
export const Icons: Story = {
  args: {label: 'Clock'},
  render: args => <SinglePicks label={args.label} options={TRANSPORT} />
};

/** Showing a recorded pick that can't change, with no handler. */
export const Disabled: Story = {
  render: args => <ChoicePills label={args.label} options={PLANETS} value="venus" isDisabled />
};

export const Hovered: Story = {play: context => hoverFirst(context, 'radio')};

export const Pressed: Story = {play: context => pressFirst(context, 'radio')};

/** The picked pill takes the keyboard's ring, and the arrow keys move the pick. */
export const Focused: Story = {play: focusByKeyboard};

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

/** One pick, kept, so picking in a story shows. */
function SinglePicks({label, options = PLANETS}: {label: string; options?: readonly PillOption[]}) {
  const [pick, setPick] = useState(options.at(-2)?.value ?? '');
  return <ChoicePills label={label} options={options} value={pick} onChange={setPick} />;
}
