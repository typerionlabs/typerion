import type {Meta, StoryObj} from '@storybook/react-vite';
import {Button} from '@typerionlabs/ui';
import {useState} from 'react';

import {ColumnPanel} from '#/ColumnPanel.tsx';
import type {TableFilter} from '#/tableState.ts';

/*
 * Constants.
 */

const meta: Meta<typeof ColumnPanel> = {
  title: 'Editor/ColumnPanel',
  component: ColumnPanel,
  parameters: {controls: {disable: true}},
  args: {
    column: {name: 'mass', align: 'end'},
    label: 'Mass',
    filter: undefined,
    isFrozen: false,
    canHide: true
  },
  render: args => <ColumnStory {...args} />
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const NumericRange: Story = {
  name: 'Numeric range',
  args: {filter: {column: 'mass', kind: 'range', min: 1.5, max: undefined}}
};
export const TextFilter: Story = {
  name: 'Text filter',
  args: {
    column: {name: 'name', align: 'start'},
    label: 'Name',
    filter: {column: 'name', kind: 'text', contains: 'Saturn'}
  }
};
export const Frozen: Story = {args: {isFrozen: true}};
export const LastVisibleColumn: Story = {name: 'Last visible column', args: {canHide: false}};

/*
 * Components.
 */

function ColumnStory(args: Parameters<typeof ColumnPanel>[0]) {
  const [filter, setFilter] = useState<TableFilter | undefined>(args.filter);
  const [isFrozen, setIsFrozen] = useState(args.isFrozen);
  const [isOpen, setIsOpen] = useState(true);
  return (
    <main>
      {isOpen ? (
        <ColumnPanel
          {...args}
          id="column-story"
          filter={filter}
          isFrozen={isFrozen}
          onFilter={(_column, next) => setFilter(next)}
          onFreeze={placement => setIsFrozen(placement === 'frozen')}
          onHide={() => setIsOpen(false)}
          onClose={() => setIsOpen(false)}
        />
      ) : (
        <Button onPress={() => setIsOpen(true)}>Open column options</Button>
      )}
    </main>
  );
}
