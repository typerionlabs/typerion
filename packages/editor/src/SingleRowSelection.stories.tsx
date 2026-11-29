import type {Meta, StoryObj} from '@storybook/react-vite';

import {SingleRowSelection} from '#/RowSelection.tsx';
import {createFakeRuntime, TableHarness} from '#/tableHarness.fixture.tsx';

const meta: Meta<typeof SingleRowSelection> = {
  title: 'Editor/SingleRowSelection',
  component: SingleRowSelection,
  parameters: {controls: {disable: true}},
  render: () => renderTable([])
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Selected: Story = {render: () => renderTable(['p01'])};

/*
 * Helpers.
 */

function renderTable(rowIds: readonly string[]) {
  const runtime = createFakeRuntime();
  return (
    <main>
      <TableHarness
        table={runtime.display(1, 3, 'one')}
        onQuery={runtime.onQuery}
        initialPicks={{rowIds, revision: 0, dropped: 0}}
      />
    </main>
  );
}
