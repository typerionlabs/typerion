import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {Radio, RadioGroup} from '#/RadioGroup.tsx';
import type {RadioGroupProps} from '#/RadioGroup.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/RadioGroup',
  component: RadioGroup,
  args: {
    label: 'Planet',
    value: 'venus',
    onChange: () => undefined,
    isLabelHidden: false,
    isDisabled: false,
    children: [
      <Radio key="mercury" value="mercury">
        Mercury
      </Radio>,
      <Radio key="venus" value="venus">
        Venus
      </Radio>,
      <Radio key="earth" value="earth">
        Earth
      </Radio>
    ]
  },
  parameters: {controls: {include: ['label', 'isLabelHidden', 'isDisabled']}},
  render: args => <KeptGroup {...args} />
} satisfies Meta<typeof RadioGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Every option empty, as a table of one pick starts. */
export const NonePicked: Story = {name: 'None picked', args: {value: undefined}};

/** The picked option takes the keyboard's ring, and the arrow keys move the pick. */
export const Focused: Story = {play: focusByKeyboard};

/** Its options fade, so it reads as unavailable on a touch screen too. */
export const Disabled: Story = {args: {isDisabled: true}};

/*
 * Helpers.
 */

/** The group with its own pick, so picking in a story shows. */
function KeptGroup({value, ...props}: RadioGroupProps) {
  const [picked, setPicked] = useState(value);
  return <RadioGroup {...props} value={picked} onChange={setPicked} />;
}
