import type {DataCell} from '@typerionlabs/format';
import {parseCsv} from '@typerionlabs/format/data';
import type {DataSettings} from '@typerionlabs/format/data';
import {useIsHydrated} from '@typerionlabs/ui';
import {lazy, Suspense, useRef, useState} from 'react';

import {gridFallback} from '#/DataGrid.styles.ts';
import type {DataGrid as GridComponent} from '#/DataGrid.tsx';
import type {DataGridActions} from '#/types/dataGrid.ts';
import type {CellEditorLinks} from '#/types/source.ts';
import {readEntryColumn, VIM_ENTER_EVENT} from '#/vimCells.ts';
import type {VimEntry} from '#/vimCells.ts';

const gridModule: {Component: typeof GridComponent | undefined} = {
  Component: undefined
};
const LazyDataGrid = lazy(loadDataGrid);
const FALLBACK_LINES = 13;

/** A notebook without data never loads the grid's editing code. */
export function DataCellBody({
  cell,
  onChange,
  links,
  onActionsChange
}: {
  readonly cell: DataCell;
  readonly onChange: (source: string, settings: DataSettings) => void;
  readonly links: CellEditorLinks;
  readonly onActionsChange: (actions: DataGridActions | undefined) => void;
}) {
  const isHydrated = useIsHydrated();
  const [DataGrid] = useState(() => gridModule.Component ?? LazyDataGrid);
  const arrival = useRef<{entry: VimEntry | undefined; wantsFocus: boolean}>({
    entry: undefined,
    wantsFocus: false
  });
  const [attachFallback] = useState(() => (fallback: HTMLPreElement | null) => {
    if (fallback === null) {
      return;
    }
    const enter = (event: Event): void => {
      arrival.current.entry = (event as CustomEvent<VimEntry>).detail;
    };
    fallback.addEventListener(VIM_ENTER_EVENT, enter);
    return () => {
      // Ref cleanup runs before removal, while the stand-in can still own focus.
      arrival.current.wantsFocus = fallback.ownerDocument.activeElement === fallback;
      fallback.removeEventListener(VIM_ENTER_EVENT, enter);
    };
  });
  const fallback = (
    <pre
      ref={attachFallback}
      className={gridFallback}
      data-grid-stand-in=""
      tabIndex={0}
      role="region"
      aria-label={`Data of cell ${cell.name}`}
    >
      {cell.source.split('\n').slice(0, FALLBACK_LINES).join('\n')}
    </pre>
  );
  if (!isHydrated) {
    return fallback;
  }
  return (
    <Suspense fallback={fallback}>
      <DataGrid
        cellName={cell.name}
        source={cell.source}
        columns={cell}
        onChange={onChange}
        onActionsChange={onActionsChange}
        onViewChange={view => {
          if (view === undefined) {
            links.onViewChange(undefined);
            return;
          }
          const {entry, wantsFocus} = arrival.current;
          arrival.current = {entry: undefined, wantsFocus: false};
          const span = computeEntrySpan(cell.source, entry);
          if (span !== undefined) {
            view.reveal(span, wantsFocus ? 'focus' : 'select');
          } else if (wantsFocus) {
            view.focus();
          }
          // Expose the view after the older arrival, so pending registry reveals take precedence.
          links.onViewChange(view);
        }}
        onRun={links.onRun}
      />
    </Suspense>
  );
}

/*
 * Helpers.
 */

/**
 * Keeps grid editing code out of notebooks without data cells.
 * @sideEffect Loads the grid before a prepared draft replaces its cached cells.
 */
export async function loadDataGrid() {
  const module = await import('#/DataGrid.tsx');
  gridModule.Component = module.DataGrid;
  return {default: module.DataGrid};
}

function computeEntrySpan(
  source: string,
  entry: VimEntry | undefined
): {readonly from: number; readonly to: number} | undefined {
  if (entry === undefined) {
    return undefined;
  }
  const records = parseCsv(source).records;
  const record = entry.edge === 'first' ? records[0] : records.at(-1);
  const column = Math.min(readEntryColumn(entry, 'field'), Math.max(0, (record?.length ?? 0) - 1));
  return record?.[column];
}
