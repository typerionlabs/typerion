import '#/index.css';
import type {DataSettings} from '@typerionlabs/format/data';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {DataGrid} from '#/DataGrid.tsx';
import {keyBindingsChanged} from '#/state/preferences.ts';
import {createEditorStore} from '#/state/store.ts';
import type {DataGridActions} from '#/types/dataGrid.ts';
import type {CellSourceView} from '#/types/source.ts';

const SETTINGS: DataSettings = {key: 'name', set: [], types: []};

type ObservedGrid = {
  view: CellSourceView | undefined;
  actions: DataGridActions | undefined;
  readonly changes: string[];
};

export async function renderColdGrid(cellName: string, source: string, onChange?: (source: string) => void) {
  const store = createEditorStore();
  store.dispatch(keyBindingsChanged('vim'));
  const observed: ObservedGrid = {view: undefined, actions: undefined, changes: []};
  const screen = await render(
    <Provider store={store}>
      <ColdGrid
        cellName={cellName}
        source={source}
        onChange={next => {
          observed.changes.push(next);
          onChange?.(next);
        }}
        onViewChange={view => {
          observed.view = view;
        }}
        onActionsChange={actions => {
          observed.actions = actions;
        }}
      />
    </Provider>
  );
  return {screen, scope: page.elementLocator(screen.container), observed};
}

function ColdGrid({
  cellName,
  source,
  onViewChange,
  onActionsChange,
  onChange
}: {
  cellName: string;
  source: string;
  onViewChange: (view: CellSourceView | undefined) => void;
  onActionsChange: (actions: DataGridActions | undefined) => void;
  onChange: (source: string) => void;
}) {
  const [snapshot, setSnapshot] = useState({source, columns: SETTINGS});
  return (
    <main>
      <h1>{cellName}</h1>
      <DataGrid
        cellName={cellName}
        {...snapshot}
        onChange={(nextSource, columns) => {
          onChange(nextSource);
          setSnapshot({source: nextSource, columns});
        }}
        onViewChange={onViewChange}
        onActionsChange={onActionsChange}
        onRun={() => {
          throw new Error('Row commands must not run the notebook.');
        }}
      />
      <output aria-label={`Stored CSV for ${cellName}`}>{snapshot.source}</output>
    </main>
  );
}
