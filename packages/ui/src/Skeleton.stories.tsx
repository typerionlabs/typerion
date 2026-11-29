import type {Meta, StoryObj} from '@storybook/react-vite';

import {Skeleton} from '#/Skeleton.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Skeleton',
  component: Skeleton,
  args: {shape: 'line', width: 'menu', motion: 'pulse'},
  argTypes: {
    shape: {control: 'inline-radio', options: ['line', 'block', 'row']},
    width: {control: 'select', options: [undefined, 'menu', 'icon']},
    fraction: {control: 'select', options: [undefined, 'half', 'twoThirds', 'threeQuarters']},
    height: {control: 'select', options: [undefined, 'control.md', 'file.lines']},
    motion: {control: 'inline-radio', options: ['pulse', 'none']}
  },
  parameters: {controls: {include: ['shape', 'width', 'fraction', 'height', 'motion']}},
  render: args => (
    <section aria-label="Notebooks" aria-busy="true">
      <Skeleton {...args}>
        {args.shape === 'row' && (
          <>
            <Skeleton shape="block" width="icon" height="icon" motion={args.motion} />
            <Skeleton fraction="twoThirds" motion={args.motion} />
          </>
        )}
      </Skeleton>
    </section>
  )
} satisfies Meta<typeof Skeleton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Pending: Story = {};

export const Composed: Story = {
  parameters: {controls: {disable: true}},
  render: () => (
    <section aria-label="Notebook" aria-busy="true">
      <Skeleton shape="row">
        <Skeleton shape="block" width="icon" height="icon" />
        <Skeleton fraction="twoThirds" />
      </Skeleton>
      <Skeleton shape="block" height="file.lines" />
    </section>
  )
};
