import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import type {ValueTreeNode} from '#/types/valueTree.ts';
import {ValueTree} from '#/ValueTree.tsx';

/*
 * Constants.
 */

const FORECAST: readonly ValueTreeNode[] = [
  {
    kind: 'value',
    id: 'forecast',
    label: 'forecast',
    separator: '=',
    preview: '{city: "Seattle", hours: [Array(48)]}',
    isExpandable: true,
    children: [
      {
        kind: 'value',
        id: 'forecast/0',
        label: 'city',
        separator: '=',
        preview: '"Seattle"',
        isExpandable: false,
        children: []
      },
      {
        kind: 'value',
        id: 'forecast/1',
        label: 'hours',
        separator: '=',
        preview: '[11.5, 11.2, 10.9, 10.4, 10.1, 9.8, 9.6, 9.5, 9.9, 10.8, 12.1, 13.4, … 36 more]',
        isExpandable: true,
        children: [
          {
            kind: 'value',
            id: 'forecast/1/0',
            label: '0',
            separator: '=',
            preview: '11.5',
            isExpandable: false,
            children: []
          },
          {kind: 'note', id: 'forecast/1/more', text: '… 47 more'}
        ]
      }
    ]
  },
  {
    kind: 'value',
    id: 'count',
    label: 'count',
    separator: '=',
    preview: '48',
    isExpandable: false,
    children: []
  }
];

const meta = {
  title: 'UI/ValueTree',
  component: ValueTree,
  args: {'aria-label': 'Exports', nodes: FORECAST, expandedIds: new Set(), onExpandedChange: () => undefined},
  parameters: {controls: {disable: true}},
  render: args => <ValueTreeExample {...args} />
} satisfies Meta<typeof ValueTree>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

/** Open two levels down, with a level that left entries out. */
export const Open: Story = {args: {expandedIds: new Set(['forecast', 'forecast/1'])}};

/*
 * Helpers.
 */

function ValueTreeExample({expandedIds, ...props}: Parameters<typeof ValueTree>[0]) {
  const [openIds, setOpenIds] = useState(expandedIds);
  return <ValueTree {...props} expandedIds={openIds} onExpandedChange={setOpenIds} />;
}
