/*
 * The cell an author works in, which a check whose download is large may start for: the cell most
 * recently edited, or one focused on a connection fast enough to spend that download uninvited. Only in
 * edit mode, so a reader, Preview and a notebook only opened start nothing.
 */

import {useEffect, useEffectEvent, useRef, useState} from 'react';

import {readConnectionSpeed} from '#/lib/connection.ts';
import type {CellEntry} from '#/state/cells.ts';
import {useEditorSelector} from '#/state/store.ts';
import type {NotebookMode} from '#/types/chrome.ts';

/*
 * Types.
 */

type CellEntries = Readonly<Record<string, CellEntry | undefined>>;

/** Each cell's checked source as it opened, and as it was last seen. */
type CheckedSources = Map<string, {readonly opened: string; latest: string}>;

/*
 * Constants.
 */

const SOURCE_LABEL_PREFIX = 'Source of cell ';

const SOURCE_EDITOR_SELECTOR = `.cm-content[aria-label^="${SOURCE_LABEL_PREFIX}"]`;

/*
 * Hooks.
 */

/**
 * Calls `onPick` with the cell an author works in, whenever the cells' checks change, so a check can
 * run again on the cell last picked when what it reads changes.
 * @sideEffect Listens for focus on the page.
 */
export function useWorkedCell(mode: NotebookMode, onPick: (cellName: string) => void): void {
  const cells = useEditorSelector(state => state.cells.entities);
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const checkedSources = useRef<CheckedSources>(new Map());
  const lastPicked = useRef<string | undefined>(undefined);
  const pick = useEffectEvent(onPick);

  useEffect(() => {
    if (mode !== 'edit') {
      return undefined;
    }
    const noteFocus = (event: FocusEvent): void => {
      const cellName = readFocusedCell(event.target);
      if (cellName !== undefined && readConnectionSpeed() === 'fast') {
        setFocused(cellName);
      }
    };
    document.addEventListener('focusin', noteFocus);
    return () => document.removeEventListener('focusin', noteFocus);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'edit') {
      return;
    }
    const target = pickWorkedCell(cells, checkedSources.current, focused, lastPicked.current);
    if (target === undefined) {
      return;
    }
    lastPicked.current = target;
    pick(target);
  }, [cells, focused, mode]);
}

/*
 * Helpers.
 */

/**
 * The cell edited this time, else the one focused, else the one picked last.
 * @sideEffect Records each cell's latest checked source in `sources`.
 */
export function pickWorkedCell(
  cells: Readonly<Record<string, CellEntry | undefined>>,
  sources: Map<string, {readonly opened: string; latest: string}>,
  focused: string | undefined,
  lastPicked: string | undefined
): string | undefined {
  return readEditedCell(cells, sources) ?? focused ?? lastPicked;
}

/**
 * The cell whose checked source changed this time from the one it had before, among those that have
 * changed since they opened, or none. A source a newer saved version installed is no edit, as the
 * opened one isn't.
 * @sideEffect Records each cell's latest checked source in `sources`.
 */
function readEditedCell(cells: CellEntries, sources: CheckedSources): string | undefined {
  const edited = Object.values(cells).flatMap(entry => {
    const source = entry?.checked?.source;
    if (entry === undefined || source === undefined) {
      return [];
    }
    const known = sources.get(entry.name);
    if (known === undefined) {
      sources.set(entry.name, {opened: source, latest: source});
      return [];
    }
    const isChanged = known.latest !== source;
    known.latest = source;
    return isChanged && source !== known.opened && source !== entry.installedSource ? [entry.name] : [];
  });
  return edited.at(-1);
}

/** The name of the cell whose source editor `target` is, or none for anything else. */
function readFocusedCell(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) {
    return undefined;
  }
  const label = target.closest(SOURCE_EDITOR_SELECTOR)?.getAttribute('aria-label');
  return label?.slice(SOURCE_LABEL_PREFIX.length);
}
