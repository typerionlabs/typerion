import type {Meta, StoryObj} from '@storybook/react-vite';

import {NativeButton} from '#/NativeButton.tsx';
import {focusByKeyboard, hoverFirst, pressFirst} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/NativeButton',
  component: NativeButton,
  args: {children: 'Play', onPress: () => undefined, variant: 'secondary', size: 'sm', isDisabled: false},
  argTypes: {
    children: {control: 'text'},
    variant: {control: 'inline-radio', options: ['primary', 'secondary', 'quiet']},
    size: {control: 'inline-radio', options: ['md', 'sm']}
  },
  parameters: {controls: {include: ['children', 'variant', 'size', 'isDisabled']}}
} satisfies Meta<typeof NativeButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Faded, so it reads as unavailable on a touch screen too. */
export const Disabled: Story = {args: {isDisabled: true}};

/** Its hover and press are the browser's own, gated to a device that hovers. */
export const Hovered: Story = {args: {variant: 'primary'}, play: context => hoverFirst(context, 'button')};

export const Pressed: Story = {play: context => pressFirst(context, 'button')};

export const Focused: Story = {play: focusByKeyboard};
