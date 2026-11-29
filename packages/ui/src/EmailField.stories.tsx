import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {EmailField} from '#/EmailField.tsx';
import type {EmailFieldProps} from '#/EmailField.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/EmailField',
  component: EmailField,
  args: {
    label: 'Email',
    value: '',
    onChange: () => undefined,
    autoComplete: 'email',
    description: 'Where we send sign-in links.',
    isRequired: false
  },
  parameters: {
    controls: {
      include: ['label', 'description', 'problem', 'isRequired', 'placeholder', 'isDisabled', 'isReadOnly']
    }
  },
  render: args => <ControlledEmailField {...args} />
} satisfies Meta<typeof EmailField>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Focused: Story = {play: focusByKeyboard};

export const Inline: Story = {args: {labelPlacement: 'inline'}};

/** Its problem shows in the description's place, in the danger color. */
export const Invalid: Story = {args: {value: 'milo@', problem: 'Enter a whole email address.'}};

/** A hint of what to type while it's empty, quieter than what's typed. */
export const Placeholder: Story = {args: {placeholder: 'name@example.com'}};

/** Faded, with its label quieted, so it reads as unavailable on a touch screen too. */
export const Disabled: Story = {args: {isDisabled: true, value: 'milo@example.com'}};

/*
 * Helpers.
 */

/** The field with its own value, so typing in a story shows. */
function ControlledEmailField({value, ...props}: EmailFieldProps) {
  const [shownValue, setShownValue] = useState(value);
  return <EmailField {...props} value={shownValue} onChange={setShownValue} />;
}
