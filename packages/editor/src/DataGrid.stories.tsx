import type {Meta, StoryObj} from '@storybook/react-vite';
import {QueryClient} from '@tanstack/react-query';
import type {DataSettings} from '@typerionlabs/format/data';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {expect, userEvent, waitFor, within} from 'storybook/test';

import {AppShell} from '#/AppShell.tsx';
import {DataGrid} from '#/DataGrid.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {createEditorStore} from '#/state/store.ts';

const SETTINGS: DataSettings = {key: 'name', set: ['kind'], types: []};
const SOURCE =
  'name,kind,mass,rings,discovered\nSaturn,planet,95.16,yes,1610-07-01\nNeptune,planet,17.15,yes,1846-09-23\nCeres,dwarf,0.00015,no,1801-01-01';

/** Like the draft story, this exercises the real editor and checker without claiming a sandbox run. */
const UNSERVED_SANDBOX = 'http://sandbox.localhost:1';

const meta = {
  title: 'Editor/Data grid',
  component: GridStory,
  args: {source: SOURCE, columns: SETTINGS},
  parameters: {controls: {disable: true}},
  render: args => <GridStory source={args.source} columns={args.columns} />
} satisfies Meta<typeof GridStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const TypedValues: Story = {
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

export const EmptyTable: Story = {args: {source: '', columns: {key: undefined, set: [], types: []}}};
export const ConnectedNotebook: Story = {
  parameters: {layout: 'fullscreen'},
  render: () => <ConnectedGridStory />,
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await canvas.findByRole('grid', {name: 'Data of cell observations'});
    await userEvent.click(canvas.getByRole('button', {name: 'Actions for cell observations'}));
    const menu = await body.findByRole('menu');
    await expect(await body.findByRole('menuitem', {name: 'Import table…'})).not.toHaveAttribute(
      'aria-disabled',
      'true'
    );
    await expect(await body.findByRole('menuitem', {name: 'Export CSV'})).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(menu).not.toBeInTheDocument());
  }
};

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

function ConnectedGridStory() {
  const [queryClient] = useState(() => new QueryClient());
  const [host] = useState(() =>
    createMemoryHost({
      sandboxOrigin: UNSERVED_SANDBOX,
      notebooks: {
        grid: `---\ntyperion: 1\ntitle: Editable observations\nsummary: ''\n---\n\n\`\`\`csv {#observations key=name set=kind}\n${SOURCE}\n\`\`\`\n`
      }
    })
  );
  return (
    <EditorProvider host={host} queryClient={queryClient}>
      <AppShell currentId="grid">
        <DraftPage id="grid" />
      </AppShell>
    </EditorProvider>
  );
}
