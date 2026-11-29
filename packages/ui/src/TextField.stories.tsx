import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {focusByKeyboard} from '#/storybook.fixture.tsx';
import {TextField} from '#/TextField.tsx';
import type {TextFieldProps} from '#/TextField.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/TextField',
  component: TextField,
  args: {
    label: 'Email',
    value: '',
    onChange: () => undefined,
    autoComplete: 'email',
    type: 'email',
    description: 'Where we send sign-in links.',
    isRequired: false
  },
  argTypes: {
    type: {control: 'inline-radio', options: ['text', 'email', 'password'], if: {arg: 'rows', exists: false}},
    description: {control: 'text', if: {arg: 'problem', exists: false}},
    problem: {control: 'text'},
    rows: {control: {type: 'number', min: 1, max: 10}},
    placeholder: {control: 'text'},
    isDisabled: {control: 'boolean'},
    isReadOnly: {control: 'boolean'}
  },
  parameters: {
    controls: {
      include: [
        'label',
        'type',
        'description',
        'problem',
        'isRequired',
        'rows',
        'placeholder',
        'isDisabled',
        'isReadOnly'
      ]
    }
  },
  render: args => <ControlledTextField {...args} />
} satisfies Meta<typeof TextField>;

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

export const ReadOnly: Story = {
  name: 'Read only',
  args: {isReadOnly: true, value: 'https://app.example/guest/abcdefghijklmnop'}
};

/** A few sentences rather than one value. */
export const Multiline: Story = {
  args: {
    label: 'Description',
    type: 'text',
    autoComplete: 'off',
    rows: 3,
    description: 'Shown under the title.',
    value: 'Orbits of the inner planets, drawn from their published elements.'
  }
};

/*
 * Helpers.
 */

/** The field with its own value, so typing in a story shows. */
function ControlledTextField({value, ...props}: TextFieldProps) {
  const [shownValue, setShownValue] = useState(value);
  return <TextField {...props} value={shownValue} onChange={setShownValue} />;
}
