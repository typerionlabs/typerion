import type {Meta, StoryObj} from '@storybook/react-vite';

import {Chip} from '#/Chip.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** The surfaces a chip sits on, from the page to a cell or card. */
const SURFACES = [
  {label: 'Page', className: css({backgroundColor: 'page', padding: 'control.inline'})},
  {label: 'Cell or card', className: css({backgroundColor: 'surface', padding: 'control.inline'})}
] as const;

const meta = {
  title: 'UI/Chip',
  component: Chip,
  args: {children: 'Python'},
  argTypes: {children: {control: 'text'}},
  parameters: {controls: {include: ['children']}}
} satisfies Meta<typeof Chip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const OnEachSurface: Story = {
  name: 'On each surface',
  render: args => (
    <>
      {SURFACES.map(({label, className}) => (
        <p key={label} className={className}>
          {label} <Chip {...args} />
        </p>
      ))}
    </>
  )
};
