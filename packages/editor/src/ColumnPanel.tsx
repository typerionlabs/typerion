import {Button, NumberField, TextField} from '@typerionlabs/ui';
import {useEffect, useRef} from 'react';
import type {KeyboardEvent} from 'react';

import type {TableDisplay} from '#/DataTable.tsx';
import type {TableFilter} from '#/tableState.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * One column's options, in place above its table: its filter, which applies once typing rests, and
 * whether it shows or stays put. Its first field takes focus, and Escape or Done closes it.
 */
export function ColumnPanel({
  id,
  column,
  label,
  filter,
  isFrozen,
  canHide,
  onFilter,
  onFreeze,
  onHide,
  onClose
}: {
  id: string;
  column: TableDisplay['columns'][number];
  label: string;
  filter: TableFilter | undefined;
  isFrozen: boolean;
  /** False for the last column shown, which a table always keeps. */
  canHide: boolean;
  onFilter: (column: string, filter: TableFilter | undefined) => void;
  onFreeze: (placement: 'frozen' | 'free') => void;
  onHide: () => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panelRef.current?.querySelector('input')?.focus();
  }, []);
  const close = (): void => {
    commitTyping(panelRef.current);
    onClose();
  };
  const closeOnEscape = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };
  return (
    <div
      ref={panelRef}
      id={id}
      className={columnPanel}
      role="group"
      aria-label={`Column ${label}`}
      onKeyDown={closeOnEscape}
    >
      <span className={columnName}>{label}</span>
      {column.align === 'end' ? (
        <RangeFilter column={column.name} filter={filter} onFilter={onFilter} />
      ) : (
        <TextField
          label="Contains"
          labelPlacement="inline"
          autoComplete="off"
          value={filter?.kind === 'text' ? filter.contains : ''}
          onChange={contains =>
            onFilter(column.name, contains === '' ? undefined : {column: column.name, kind: 'text', contains})
          }
        />
      )}
      <Button
        size="sm"
        aria-pressed={isFrozen}
        onPress={event => {
          // Safari leaves a pressed button unfocused, which would take Escape out of the panel.
          if (event.target instanceof HTMLElement) {
            event.target.focus();
          }
          onFreeze(isFrozen ? 'free' : 'frozen');
        }}
      >
        Freeze
      </Button>
      <Button
        size="sm"
        isDisabled={!canHide}
        onPress={() => {
          onHide();
          close();
        }}
      >
        Hide
      </Button>
      <Button size="sm" onPress={close}>
        Done
      </Button>
    </div>
  );
}

/** A number column's filter: its rows from a least to a most, either end open. */
function RangeFilter({
  column,
  filter,
  onFilter
}: {
  column: string;
  filter: TableFilter | undefined;
  onFilter: (column: string, filter: TableFilter | undefined) => void;
}) {
  const range = filter?.kind === 'range' ? filter : {min: undefined, max: undefined};
  const set = (min: number | undefined, max: number | undefined): void =>
    onFilter(column, min === undefined && max === undefined ? undefined : {column, kind: 'range', min, max});
  return (
    <span className={rangeFilter}>
      <NumberField label="From" value={range.min} onChange={min => set(min, range.max)} />
      <NumberField label="to" value={range.max} onChange={max => set(range.min, max)} />
    </span>
  );
}

/*
 * Styles.
 */

/** Above the table, so nothing it holds is clipped by the table's scroll box. */
const columnPanel = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'table.gap',
  paddingBlock: 'table.block',
  paddingInline: 'table.inline',
  fontSize: 'log',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'control'
});

const columnName = css({alignSelf: 'center', fontFamily: 'code'});

const rangeFilter = css({
  display: 'inline-flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'table.gap',
  minWidth: 'none',
  maxWidth: 'fill',
  narrowDown: {width: 'fill'}
});

/*
 * Helpers.
 */

/**
 * Commits a number typed in `panel`, which a number field takes only as it loses focus, so closing the
 * panel with Escape keeps it as a text filter keeps its text.
 * @sideEffect Blurs the focused field.
 */
function commitTyping(panel: HTMLElement | null): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && panel?.contains(focused) === true) {
    focused.blur();
  }
}
