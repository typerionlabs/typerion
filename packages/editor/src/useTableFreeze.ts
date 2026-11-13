import {useEffect, useLayoutEffect, useState} from 'react';
import type {RefObject} from 'react';

/*
 * Types.
 */

type ShownColumn = {readonly column: {readonly name: string}; readonly index: number};

type Fit = {readonly starts: readonly number[]; readonly isAutoFreezable: boolean};

export type TableFreeze<T extends ShownColumn = ShownColumn> = {
  readonly columns: readonly T[];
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
export function useTableFreeze<T extends ShownColumn>(
  scrollRef: RefObject<HTMLDivElement | null>,
  columns: readonly T[],
  tableKey: string
): TableFreeze<T> {
  const [readerFrozen, setReaderFrozen] = useState<readonly string[] | undefined>(undefined);
  const [fit, setFit] = useState<Fit>(NO_FIT);
  const [, setResizes] = useState(0);
  const automatic = fit.isAutoFreezable && columns[0] !== undefined ? [columns[0].column.name] : [];
  const {columns: ordered, frozen} = computeFrozenColumns(columns, readerFrozen ?? automatic);
  const observedColumns = JSON.stringify([columns.map(({column}) => column.name), frozen]);

  useLayoutEffect(() => {
    const box = scrollRef.current;
    const table = box?.querySelector('table');
    const cells = [...(table?.tHead?.rows[0]?.cells ?? [])];
    if (box === null || box === undefined || table === null || table === undefined || cells.length === 0) {
      return;
    }
    // Widths stay valid after horizontal scrolling. A running total keeps every measure linear.
    let start = 0;
    const starts = cells.map(cell => {
      const previous = start;
      start += cell.offsetWidth;
      return previous;
    });
    const firstValues = cells.findIndex(cell => cell.dataset.select === undefined);
    const first = cells[firstValues];
    const isAutoFreezable =
      first !== undefined &&
      table.scrollWidth > box.clientWidth &&
      (starts[firstValues] ?? 0) + first.offsetWidth <= box.clientWidth * AUTO_FREEZE_SHARE;
    setFit(current =>
      current.isAutoFreezable === isAutoFreezable &&
      current.starts.length === starts.length &&
      current.starts.every((start, index) => start === starts[index])
        ? current
        : {starts, isAutoFreezable}
    );
  });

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
export function computeFrozenColumns<T extends ShownColumn>(
  columns: readonly T[],
  selected: readonly string[]
): Pick<TableFreeze<T>, 'columns' | 'frozen'> {
  const byName = new Map(columns.map(column => [column.column.name, column]));
  const pinned = selected.flatMap(name => {
    const column = byName.get(name);
    return column === undefined ? [] : [column];
  });
  const frozen = pinned.map(({column}) => column.name);
  const pinnedNames = new Set(frozen);
  return {columns: [...pinned, ...columns.filter(({column}) => !pinnedNames.has(column.name))], frozen};
}
