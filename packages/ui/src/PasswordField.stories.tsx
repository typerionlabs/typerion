import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {PasswordField} from '#/PasswordField.tsx';
import type {PasswordFieldProps} from '#/PasswordField.tsx';

const meta = {
  title: 'UI/PasswordField',
  component: PasswordField,
  args: {label: 'Password', autoComplete: 'current-password', value: '', onChange: () => undefined},
  parameters: {
    controls: {
      include: ['label', 'description', 'problem', 'isRequired', 'placeholder', 'isDisabled', 'isReadOnly']
    }
  },
  render: args => <ControlledField {...args} />
} satisfies Meta<typeof PasswordField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

function ControlledField({value, ...props}: PasswordFieldProps) {
  const [shownValue, setShownValue] = useState(value);
  return <PasswordField {...props} value={shownValue} onChange={setShownValue} />;
}
