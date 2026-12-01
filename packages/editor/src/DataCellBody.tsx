import type {DataCell} from '@typerionlabs/format';
import {parseCsv} from '@typerionlabs/format/data';
import type {DataSettings} from '@typerionlabs/format/data';
import {createLazyPart, useIsHydrated, useNeededPart} from '@typerionlabs/ui';
import {useRef, useState} from 'react';

import {gridFallback} from '#/DataGrid.styles.ts';
import type {DataGridActions} from '#/types/dataGrid.ts';
import type {CellEditorLinks} from '#/types/source.ts';
import {readEntryColumn, VIM_ENTER_EVENT} from '#/vimCells.ts';
import type {VimEntry} from '#/vimCells.ts';

/**
 * The grid's editing code, which only a hydrated data cell loads, its source standing in meanwhile. A
 * grid whose code fails leaves the source in place, and a press on it asks again.
 */
const DATA_GRID = createLazyPart(() => import('#/DataGrid.tsx').then(module => module.DataGrid));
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
  const [presses, setPresses] = useState(0);
  const {loaded: DataGrid} = useNeededPart(DATA_GRID, isHydrated, {attempt: presses});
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
      onPointerDown={() => setPresses(count => count + 1)}
      role="region"
      aria-label={`Data of cell ${cell.name}`}
    >
      {cell.source.split('\n').slice(0, FALLBACK_LINES).join('\n')}
    </pre>
  );
  if (DataGrid === undefined) {
    return fallback;
  }
  return (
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
  );
}

/*
 * Helpers.
 */

/**
 * Keeps grid editing code out of notebooks without data cells.
 * @sideEffect Loads the grid before a prepared draft replaces its cached cells.
 */
export function loadDataGrid(): Promise<unknown> {
  return DATA_GRID.load();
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
