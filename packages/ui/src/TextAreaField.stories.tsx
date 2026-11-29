import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {TextAreaField} from '#/TextAreaField.tsx';
import type {TextAreaFieldProps} from '#/TextAreaField.tsx';

const meta = {
  title: 'UI/TextAreaField',
  component: TextAreaField,
  args: {
    label: 'Description',
    autoComplete: 'off',
    rows: 3,
    description: 'Shown under the title.',
    value: 'Orbits of the inner planets, drawn from their published elements.',
    onChange: () => undefined
  },
  parameters: {
    controls: {
      include: [
        'label',
        'rows',
        'description',
        'problem',
        'isRequired',
        'placeholder',
        'isDisabled',
        'isReadOnly'
      ]
    }
  },
  render: args => <ControlledField {...args} />
} satisfies Meta<typeof TextAreaField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Multiline: Story = {};

function ControlledField({value, ...props}: TextAreaFieldProps) {
  const [shownValue, setShownValue] = useState(value);
  return <TextAreaField {...props} value={shownValue} onChange={setShownValue} />;
}
