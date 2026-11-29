import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {SearchField} from '#/SearchField.tsx';
import type {SearchFieldProps} from '#/SearchField.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/SearchField',
  component: SearchField,
  args: {
    label: 'Search orbits',
    value: '',
    onChange: () => undefined,
    placeholder: 'Search',
    isDisabled: false
  },
  parameters: {controls: {include: ['placeholder', 'isDisabled']}},
  render: args => <ControlledSearchField {...args} />
} satisfies Meta<typeof SearchField>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Searching: Story = {args: {value: 'Mars'}};

export const Focused: Story = {play: focusByKeyboard};

/** Faded, as while its table loads, so it reads as unavailable on a touch screen too. */
export const Disabled: Story = {args: {isDisabled: true}};

/*
 * Helpers.
 */

function ControlledSearchField({value, ...props}: SearchFieldProps) {
  const [shownValue, setShownValue] = useState(value);
  return <SearchField {...props} value={shownValue} onChange={setShownValue} />;
}
