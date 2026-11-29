import type {Meta, StoryObj} from '@storybook/react-vite';

import {MultipleRowSelection} from '#/RowSelection.tsx';
import {createFakeRuntime, TableHarness} from '#/tableHarness.fixture.tsx';

const meta: Meta<typeof MultipleRowSelection> = {
  title: 'Editor/MultipleRowSelection',
  component: MultipleRowSelection,
  parameters: {controls: {disable: true}},
  render: () => renderTable([])
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const SomeRows: Story = {render: () => renderTable(['p01'])};
export const AllRows: Story = {render: () => renderTable(['p00', 'p01', 'p02'])};

/*
 * Helpers.
 */

function renderTable(rowIds: readonly string[]) {
  const runtime = createFakeRuntime();
  return (
    <main>
      <TableHarness
        table={runtime.display(1, 3, 'many')}
        onQuery={runtime.onQuery}
        initialPicks={{rowIds, revision: 0, dropped: 0}}
      />
    </main>
  );
}
