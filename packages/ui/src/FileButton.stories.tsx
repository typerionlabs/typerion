import type {Meta, StoryObj} from '@storybook/react-vite';

import {FileButton} from '#/FileButton.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/FileButton',
  component: FileButton,
  args: {label: 'Open…', accept: ['.typerion.md'], count: 'one', onChange: () => undefined},
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof FileButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
