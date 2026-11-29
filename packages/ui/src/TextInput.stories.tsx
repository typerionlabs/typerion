import type {Meta, StoryObj} from '@storybook/react-vite';

import {TEXT_SURFACE_STATES} from '#/storybook.fixture.tsx';
import {TextInput} from '#/TextInput.tsx';
import {textField} from '#styled-system/recipes/index.js';

const meta = {
  title: 'UI/TextInput',
  component: TextInput,
  args: {
    id: 'title-input',
    defaultValue: 'Planetary orbits',
    placeholder: '',
    disabled: false,
    readOnly: false
  },
  parameters: {controls: {include: ['placeholder', 'disabled', 'readOnly']}},
  render: args => (
    <div className={textField().root}>
      <label htmlFor={args.id} className={textField().label}>
        Title
      </label>
      <TextInput {...args} />
    </div>
  )
} satisfies Meta<typeof TextInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Focused = TEXT_SURFACE_STATES.focused;
export const Disabled = TEXT_SURFACE_STATES.disabled;
export const ReadOnly: Story = {name: 'Read only', args: {readOnly: true}};
export const Placeholder: Story = {args: {defaultValue: '', placeholder: 'Notebook title'}};
