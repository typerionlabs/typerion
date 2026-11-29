import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {RangeSlider} from '#/RangeSlider.tsx';
import type {RangeSliderProps} from '#/RangeSlider.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/RangeSlider',
  component: RangeSlider,
  args: {
    label: 'Years',
    value: [1990, 2010],
    onChange: () => undefined,
    isDisabled: false,
    min: 1950,
    max: 2025,
    step: 1,
    defaultValue: [1990, 2010],
    isReversed: false
  },
  argTypes: {isDisabled: {control: 'boolean'}, unit: {control: 'text'}},
  parameters: {controls: {include: ['label', 'isReversed', 'unit', 'isDisabled']}},
  render: args => (
    <div className={css({maxWidth: 'readableColumn'})}>
      <KeptRange {...args} />
    </div>
  )
} satisfies Meta<typeof RangeSlider>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Both thumbs at one place, either of which a drag pulls out. */
export const Together: Story = {args: {value: [2000, 2000]}};

/** Runs from its max at the left, the fill still from one thumb's centre to the other's. */
export const Reversed: Story = {args: {isReversed: true}};

export const Focused: Story = {play: focusByKeyboard};

export const Disabled: Story = {
  args: {isDisabled: true},
  parameters: {controls: {include: ['label', 'isReversed', 'unit']}},
  render: ({label, value, min, max, step, defaultValue, scale, isReversed, unit}) => (
    <div className={css({maxWidth: 'readableColumn'})}>
      <RangeSlider
        label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        defaultValue={defaultValue}
        scale={scale}
        isReversed={isReversed}
        unit={unit}
        isDisabled
      />
    </div>
  )
};

/*
 * Helpers.
 */

/** The pair with its own value, so moving it in a story shows. */
function KeptRange({value, ...props}: RangeSliderProps) {
  const [shownValue, setShownValue] = useState(value);
  return <RangeSlider {...props} value={shownValue} onChange={setShownValue} />;
}
