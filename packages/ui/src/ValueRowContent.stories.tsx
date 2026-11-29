import type {Meta, StoryObj} from '@storybook/react-vite';
import type {CSSProperties} from 'react';

import {ValueChevron, ValueRowContent} from '#/ValueRowContent.tsx';
import {valueTree} from '#styled-system/recipes/index.js';

const meta = {
  title: 'UI/ValueRowContent',
  component: ValueRowContent,
  args: {label: 'count', separator: '=', preview: '48', chevron: undefined},
  argTypes: {separator: {control: 'inline-radio', options: ['=', '=>']}},
  parameters: {controls: {include: ['label', 'separator', 'preview']}},
  render: args => (
    <div className={valueTree().root}>
      <div className={valueTree().row} style={{'--tree-item-level': 1} as CSSProperties}>
        <ValueRowContent {...args} />
      </div>
    </div>
  )
} satisfies Meta<typeof ValueRowContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Arrow: Story = {args: {label: 'forecast', separator: '=>', preview: '{hours: [Array(48)]}'}};
export const Collapsed: Story = {
  args: {label: 'hours', preview: '[11.5, 11.2, 10.9]', chevron: <ValueChevron isExpanded={false} />}
};
export const Expanded: Story = {args: {...Collapsed.args, chevron: <ValueChevron isExpanded />}};
