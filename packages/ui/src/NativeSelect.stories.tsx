import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {NativeSelect} from '#/NativeSelect.tsx';
import type {NativeSelectProps} from '#/NativeSelect.tsx';
import {focusByKeyboard, hoverFirst} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/NativeSelect',
  component: NativeSelect,
  args: {
    label: 'Scale',
    value: 'linear',
    onChange: () => undefined,
    options: [
      {value: 'linear', label: 'Linear'},
      {value: 'log', label: 'Logarithmic'},
      {value: 'sqrt', label: 'Square root'}
    ],
    isDisabled: false
  },
  parameters: {controls: {include: ['label', 'isDisabled']}},
  render: args => <ControlledSelect {...args} />
} satisfies Meta<typeof NativeSelect>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Hovered: Story = {play: context => hoverFirst(context, 'combobox')};

export const Focused: Story = {play: focusByKeyboard};

export const Disabled: Story = {args: {isDisabled: true}};

/** A chosen option too long for its container ends in an ellipsis. */
export const LongOption: Story = {
  name: 'Long option',
  decorators: [
    Story => (
      <div className={css({maxWidth: 'form.column'})}>
        <Story />
      </div>
    )
  ],
  args: {
    value: 'long',
    options: [
      {value: 'short', label: 'Short'},
      {value: 'long', label: 'The distance from the Sun in astronomical units, averaged over an orbit'}
    ]
  }
};

/*
 * Helpers.
 */

/** The menu with its own value, so choosing in a story shows. */
function ControlledSelect({value, ...props}: NativeSelectProps) {
  const [shownValue, setShownValue] = useState(value);
  return <NativeSelect {...props} value={shownValue} onChange={setShownValue} />;
}
