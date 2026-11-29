import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {TextField} from '#/TextField.tsx';
import type {TextFieldProps} from '#/TextField.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/TextField',
  component: TextField,
  args: {
    label: 'Link',
    value: 'https://app.example/guest/abcdefghijklmnop',
    onChange: () => undefined,
    autoComplete: 'off',
    isReadOnly: true
  },
  parameters: {
    controls: {
      include: ['label', 'description', 'problem', 'isRequired', 'placeholder', 'isDisabled', 'isReadOnly']
    }
  },
  render: args => <ControlledTextField {...args} />
} satisfies Meta<typeof TextField>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ReadOnly: Story = {
  name: 'Read only',
  args: {isReadOnly: true, value: 'https://app.example/guest/abcdefghijklmnop'}
};

/*
 * Helpers.
 */

/** The field with its own value, so typing in a story shows. */
function ControlledTextField({value, ...props}: TextFieldProps) {
  const [shownValue, setShownValue] = useState(value);
  return <TextField {...props} value={shownValue} onChange={setShownValue} />;
}
