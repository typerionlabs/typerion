import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {userEvent, within} from 'storybook/test';

import {ColorPicker} from '#/ColorPicker.tsx';
import type {ColorPickerProps} from '#/ColorPicker.tsx';

/*
 * Constants.
 */

/** How long a cold dev server may take to serve the picker's code. */
const PICKER_LOAD_MS = 10_000;

const meta = {
  title: 'UI/ColorPicker',
  component: ColorPicker,
  args: {label: 'Line', value: '#1f77b4', onChange: () => undefined, defaultValue: '#1f77b4'},
  parameters: {controls: {include: ['label']}},
  render: args => <KeptColor {...args} />
} satisfies Meta<typeof ColorPicker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Changed from where the author set it, so Reset can go back. */
export const Changed: Story = {args: {value: '#ff7f0e'}};

/** The picker's square of saturation and brightness, and its track of hue. */
export const Open: Story = {
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    // The picker takes the resting field's place once its code loads, which a cold dev server serves
    // slowly. A press aimed at the resting field as it goes would land on nothing.
    await canvas.findByRole('textbox', {}, {timeout: PICKER_LOAD_MS});
    await userEvent.click(canvas.getByRole('button', {name: /Color picker/}));
    await within(document.body).findByRole('dialog');
  }
};

/** A recorded color that can't change, with no handler, moved from where it was set. */
export const Disabled: Story = {
  render: ({label}) => <ColorPicker label={label} value="#ff7f0e" defaultValue="#1f77b4" isDisabled />
};

/*
 * Helpers.
 */

/** The color with its own value, so picking in a story shows. */
function KeptColor({value, ...props}: ColorPickerProps) {
  const [color, setColor] = useState(value);
  return <ColorPicker {...props} value={color} onChange={setColor} />;
}
