import type {Meta, StoryObj} from '@storybook/react-vite';

import {DataTable} from '#/DataTable.tsx';
import {createFakeRuntime, TableHarness} from '#/tableHarness.fixture.tsx';

const meta: Meta<typeof DataTable> = {
  title: 'Editor/DataTable',
  component: DataTable,
  parameters: {controls: {disable: true}},
  render: () => renderTable(3)
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Plain: Story = {};
export const Query: Story = {render: () => renderTable(23)};

/*
 * Helpers.
 */

function renderTable(rowCount: number) {
  const runtime = createFakeRuntime();
  return (
    <main>
      <TableHarness table={runtime.display(1, rowCount)} onQuery={runtime.onQuery} />
    </main>
  );
}
