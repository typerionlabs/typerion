import type {Meta, StoryObj} from '@storybook/react-vite';
import type {DataSettings} from '@typerionlabs/format/data';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {expect, userEvent, waitFor, within} from 'storybook/test';

import {DataGrid} from '#/DataGrid.tsx';
import {DataHint, OVERSIZED_DATA_HINT} from '#/hintStories.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';

/*
 * Constants.
 */

const SETTINGS: DataSettings = {key: 'name', set: ['kind'], types: []};
const SOURCE =
  'name,kind,mass,rings,discovered\nSaturn,planet,95.16,yes,1610-07-01\nNeptune,planet,17.15,yes,1846-09-23\nCeres,dwarf,0.00015,no,1801-01-01';

const meta: Meta<typeof DataGrid> = {
  title: 'Editor/DataGrid',
  component: DataGrid,
  args: {source: SOURCE, columns: SETTINGS},
  parameters: {controls: {disable: true}},
  render: args => <GridStory source={args.source} columns={args.columns} />
};
export default meta;
type Story = StoryObj<typeof meta>;

export const TypedValues: Story = {
  name: 'Typed values',
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByRole('grid', {name: 'Data of cell observations'})).toBeVisible();
    await userEvent.click(canvas.getByRole('button', {name: 'Options for column mass'}));
    const menu = await body.findByRole('menu');
    await expect(await body.findByRole('menuitemradio', {name: 'Automatic: Number'})).toHaveAttribute(
      'aria-checked',
      'true'
    );
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(menu).not.toBeInTheDocument());
  }
};

export const CorrectingValues: Story = {
  name: 'Correcting values',
  args: {
    source: 'name,count,checked\nmilo,10,yes\nVega,twenty,maybe',
    columns: {
      key: 'name',
      set: [],
      types: [
        {name: 'count', type: 'number'},
        {name: 'checked', type: 'boolean'}
      ]
    }
  },
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    const badValue = canvas.getByRole('gridcell', {name: /^twenty$/});
    await userEvent.click(badValue);
    await expect(badValue).toHaveAttribute('aria-invalid', 'true');
    await expect(canvas.getByRole('button', {name: 'Make column count text'})).toBeVisible();
  }
};

export const VirtualRows: Story = {
  name: 'Virtual rows',
  args: {
    source:
      'name,count\n' + Array.from({length: 5000}, (_, index) => `observation${index},${index}`).join('\n'),
    columns: {key: 'name', set: [], types: []}
  },
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByRole('searchbox', {name: 'Find in data cell observations'}),
      'observation4999'
    );
    await expect(canvas.getByRole('gridcell', {name: /^observation4999$/})).toBeVisible();
  }
};

export const EmptyTable: Story = {
  name: 'Empty table',
  args: {source: '', columns: {key: undefined, set: [], types: []}}
};

export const InvalidNumber: Story = {
  name: 'Invalid number',
  render: () => (
    <main>
      <DataHint columnType="number" source={'count\nmany'} />
    </main>
  )
};
export const InvalidBoolean: Story = {
  name: 'Invalid boolean',
  render: () => (
    <main>
      <DataHint columnType="boolean" source={'checked\nmaybe'} />
    </main>
  )
};
export const InvalidDate: Story = {
  name: 'Invalid date',
  render: () => (
    <main>
      <DataHint columnType="date" source={'observed\nnot-a-date'} />
    </main>
  )
};
export const TextTypeHint: Story = {
  name: 'Text type hint',
  render: () => (
    <main>
      <DataHint columnType="text" source={'count\n12\nother'} />
    </main>
  )
};
export const OversizedSet: Story = {
  name: 'Oversized set',
  render: () => (
    <main>
      <DataHint columnType="text" role="set" source={OVERSIZED_DATA_HINT} />
    </main>
  )
};
export const NumericKey: Story = {
  name: 'Numeric key',
  render: () => (
    <main>
      <DataHint columnType="number" role="key" source={'record\n12'} />
    </main>
  )
};

/*
 * Components.
 */

function GridStory({source, columns}: {source: string; columns: DataSettings}) {
  const [store] = useState(createEditorStore);
  const [snapshot, setSnapshot] = useState({source, columns});
  const [message, setMessage] = useState('');
  return (
    <Provider store={store}>
      <main>
        <h1>Editable observations</h1>
        <DataGrid
          cellName="observations"
          {...snapshot}
          onChange={(nextSource, nextColumns) => setSnapshot({source: nextSource, columns: nextColumns})}
          onViewChange={() => undefined}
          onRun={() => setMessage('Run requested for the current table.')}
          onActionsChange={() => undefined}
        />
        <p role="status">{message}</p>
      </main>
    </Provider>
  );
}
