import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {Slider} from '#/Slider.tsx';
import type {SliderProps} from '#/Slider.tsx';
import {focusByKeyboard, hoverFirst} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Slider',
  component: Slider,
  args: {
    label: 'Gravity',
    value: 9.81,
    onChange: () => undefined,
    isDisabled: false,
    min: 0,
    max: 25,
    step: 0.01,
    defaultValue: 9.81,
    scale: 'linear',
    isReversed: false,
    unit: 'm/s²'
  },
  argTypes: {
    isDisabled: {control: 'boolean'},
    scale: {control: 'inline-radio', options: ['linear', 'log']}
  },
  parameters: {controls: {include: ['label', 'isReversed', 'unit', 'isDisabled']}},
  render: args => (
    <div className={css({maxWidth: 'readableColumn'})}>
      <KeptSlider {...args} />
    </div>
  )
} satisfies Meta<typeof Slider>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Moved from where the author set it, so the track's mark shows the start and Reset can go back. */
export const Moved: Story = {args: {value: 20}};

export const Disabled: Story = {
  args: {isDisabled: true, value: 20},
  parameters: {controls: {include: ['label', 'isReversed', 'unit']}},
  render: ({onChange: _onChange, ...args}) => (
    <div className={css({maxWidth: 'readableColumn'})}>
      <Slider {...args} isDisabled />
    </div>
  )
};

/** Each order of magnitude takes the same length of track. */
export const Log: Story = {
  args: {
    label: 'Mass',
    min: 0.01,
    max: 100,
    step: undefined,
    value: 1,
    defaultValue: 1,
    scale: 'log',
    unit: 'kg'
  }
};

export const Hovered: Story = {play: context => hoverFirst(context, 'slider')};

/** Tab reaches the typed value first, then the slider. */
export const Focused: Story = {play: focusByKeyboard};

/*
 * Helpers.
 */

/** The slider with its own value, so moving it in a story shows. */
function KeptSlider({value, ...props}: SliderProps) {
  const [shownValue, setShownValue] = useState(value);
  return <Slider {...props} value={shownValue} onChange={setShownValue} />;
}
