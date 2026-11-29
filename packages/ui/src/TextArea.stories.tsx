import type {Meta, StoryObj} from '@storybook/react-vite';

import {TEXT_SURFACE_STATES} from '#/storybook.fixture.tsx';
import {TextArea} from '#/TextArea.tsx';
import {textField} from '#styled-system/recipes/index.js';

const meta = {
  title: 'UI/TextArea',
  component: TextArea,
  args: {
    id: 'description-input',
    rows: 3,
    defaultValue: 'Mercury: 0.39 au\nVenus: 0.72 au\nEarth: 1 au',
    placeholder: '',
    disabled: false,
    readOnly: false
  },
  parameters: {controls: {include: ['rows', 'placeholder', 'disabled', 'readOnly']}},
  render: args => (
    <div className={textField().root}>
      <label htmlFor={args.id} className={textField().label}>
        Description
      </label>
      <TextArea {...args} />
    </div>
  )
} satisfies Meta<typeof TextArea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Focused = TEXT_SURFACE_STATES.focused;
export const Disabled = TEXT_SURFACE_STATES.disabled;
