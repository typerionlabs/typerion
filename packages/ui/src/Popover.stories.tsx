import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {Popover, PopoverTrigger} from '#/Popover.tsx';
import {clickFirst, openByKeyboard} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';
import {center} from '#styled-system/patterns/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Popover',
  component: Popover,
  args: {label: 'Exports', placement: 'bottom start', children: undefined},
  argTypes: {
    placement: {control: 'inline-radio', options: ['bottom start', 'bottom', 'bottom end', 'top start']}
  },
  parameters: {controls: {include: ['placement']}},
  decorators: [
    Story => (
      <div className={center()}>
        <Story />
      </div>
    )
  ],
  render: ({label, placement}) => (
    <PopoverTrigger>
      <Button>Exports</Button>
      <Popover label={label} placement={placement}>
        <span className={css({fontSize: 'label', maxWidth: 'form.column'})}>
          Another notebook can import this one's exports: the totals by month and the chart's colors.
        </span>
        <Button size="sm">Copy the import</Button>
      </Popover>
    </PopoverTrigger>
  )
} satisfies Meta<typeof Popover>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Opened by a press. */
export const Open: Story = {play: context => clickFirst(context, 'button')};

/** Opened from the keyboard, which moves focus into it. */
export const OpenByKeyboard: Story = {name: 'Open by keyboard', play: openByKeyboard};
