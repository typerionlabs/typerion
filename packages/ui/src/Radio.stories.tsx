import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import type {ComponentProps} from 'react';

import {Radio, RadioGroup} from '#/RadioGroup.tsx';
import {clickFirst, focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Radio',
  component: Radio,
  args: {value: 'venus', children: 'Venus', isDisabled: false},
  argTypes: {children: {control: 'text'}, isLabelHidden: {control: 'boolean'}},
  parameters: {controls: {include: ['children', 'isDisabled', 'isLabelHidden']}},
  render: args => <KeptRadio {...args} />
} satisfies Meta<typeof Radio>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Focused: Story = {play: focusByKeyboard};
export const Disabled: Story = {args: {isDisabled: true}};
export const Selected: Story = {play: context => clickFirst(context, 'radio')};
export const HiddenLabel: Story = {name: 'Hidden label', args: {isLabelHidden: true}};

/*
 * Helpers.
 */

function KeptRadio(props: ComponentProps<typeof Radio>) {
  const [value, setValue] = useState<string | undefined>(undefined);
  return (
    <RadioGroup label="Planet" value={value} onChange={setValue}>
      <Radio {...props} />
    </RadioGroup>
  );
}
