import {useEffect, useLayoutEffect, useState} from 'react';
import type {RefObject} from 'react';

import type {TableDisplay} from '#/DataTable.tsx';

/*
 * Types.
 */

type Fit = {readonly starts: readonly number[]; readonly isAutoFreezable: boolean};

export type TableFreeze = {
  readonly columns: readonly {readonly column: TableDisplay['columns'][number]; readonly index: number}[];
  readonly frozen: readonly string[];
  readonly starts: readonly number[];
  readonly setPlacement: (column: string, placement: 'frozen' | 'free') => void;
};

/*
 * Constants.
 */

/** A wider first column would leave too little of the table to scroll. */
const AUTO_FREEZE_SHARE = 0.4;

const NO_FIT: Fit = {starts: [], isAutoFreezable: false};

/**
 * Reader pinning replaces the automatic first-column freeze and survives a hidden column.
 * @sideEffect Watches the table's size.
 */
export function useTableFreeze(
  scrollRef: RefObject<HTMLDivElement | null>,
  columns: TableFreeze['columns'],
  tableKey: string
): TableFreeze {
  const [readerFrozen, setReaderFrozen] = useState<readonly string[] | undefined>(undefined);
  const [fit, setFit] = useState<Fit>(NO_FIT);
  const [resizes, setResizes] = useState(0);
  const automatic = fit.isAutoFreezable && columns[0] !== undefined ? [columns[0].column.name] : [];
  const {columns: ordered, frozen} = computeFrozenColumns(columns, readerFrozen ?? automatic);
  const observedColumns = JSON.stringify([columns.map(({column}) => column.name), frozen]);

  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (box === null) {
      return;
    }
    const table = box.querySelector('table');
    if (table === null) {
      return;
    }
    const next = measureTableFit(box, table);
    setFit(current => (checkIsSameFit(current, next) ? current : next));
  }, [scrollRef, tableKey, observedColumns, resizes]);

  useEffect(() => {
    const box = scrollRef.current;
    const table = box?.querySelector('table');
    if (box === null || box === undefined || table === null || table === undefined) {
      return undefined;
    }
    const observer = new ResizeObserver(() => setResizes(count => count + 1));
    observer.observe(box);
    observer.observe(table);
    for (const cell of table.tHead?.rows[0]?.cells ?? []) {
      observer.observe(cell);
    }
    return () => observer.disconnect();
  }, [scrollRef, tableKey, observedColumns]);

  return {
    columns: ordered,
    frozen,
    starts: fit.starts,
    setPlacement: (column, placement) => {
      setReaderFrozen(current => {
        const previous = current ?? automatic;
        if (placement === 'free') {
          return previous.filter(name => name !== column);
        }
        return previous.includes(column) ? previous : [...previous, column];
      });
    }
  };
}

/*
 * Helpers.
 */

/** Keeps pins in reader order and each value's original index, without dropping hidden pins. */
export function computeFrozenColumns(
  columns: TableFreeze['columns'],
  selected: readonly string[]
): Pick<TableFreeze, 'columns' | 'frozen'> {
  const byName = new Map(columns.map(column => [column.column.name, column]));
  const pinned = selected.flatMap(name => {
    const column = byName.get(name);
    return column === undefined ? [] : [column];
  });
  const frozen = pinned.map(({column}) => column.name);
  const pinnedNames = new Set(frozen);
  return {columns: [...pinned, ...columns.filter(({column}) => !pinnedNames.has(column.name))], frozen};
}

/** @sideEffect Reads the table's layout. */
function measureTableFit(box: HTMLElement, table: HTMLTableElement): Fit {
  const cells = [...(table.tHead?.rows[0]?.cells ?? [])];
  // Widths stay valid after horizontal scrolling. A running total keeps every measure linear.
  let start = 0;
  const starts = cells.map(cell => {
    const previous = start;
    start += cell.offsetWidth;
    return previous;
  });
  const firstValues = cells.findIndex(cell => cell.dataset.select === undefined);
  return {
    starts,
    isAutoFreezable: checkCanAutoFreeze(box, table, cells[firstValues], starts[firstValues] ?? 0)
  };
}

function checkCanAutoFreeze(
  box: HTMLElement,
  table: HTMLTableElement,
  first: HTMLTableCellElement | undefined,
  start: number
): boolean {
  if (first === undefined) {
    return false;
  }
  return (
    table.scrollWidth > box.clientWidth && start + first.offsetWidth <= box.clientWidth * AUTO_FREEZE_SHARE
  );
}

function checkIsSameFit(current: Fit, next: Fit): boolean {
  return (
    current.isAutoFreezable === next.isAutoFreezable &&
    current.starts.length === next.starts.length &&
    current.starts.every((start, index) => start === next.starts[index])
  );
}
