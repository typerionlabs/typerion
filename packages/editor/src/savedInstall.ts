/*
 * A newer saved version installed into the open notebook in place, through the paths the person's own
 * edits take, so what it leaves alone keeps its outputs, controls and undo. A version the open notebook
 * can't take answers `rebuild`, and the page reopens on it, holding the reader where they were.
 */

import type {Cell, DataCell, Lock, Notebook} from '@typerionlabs/format';
import {announce} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useLayoutEffect, useRef} from 'react';
import type {RefObject} from 'react';

import type {NotebookAuthoring} from '#/cellAuthoring.ts';
import type {EditorRegistry} from '#/editorRegistry.ts';
import {cellSourceInstalled} from '#/state/cells.ts';
import {
  cellFieldsChanged,
  cellReadPartsChanged,
  packageLockUpdated,
  previewChanged,
  referencesChanged,
  summaryChanged,
  titleChanged
} from '#/state/notebook.ts';
import type {CellRow} from '#/state/notebook.ts';
import type {EditorDispatch} from '#/state/store.ts';
import type {NotebookMode} from '#/types/chrome.ts';
import type {DraftNotebookAccess, NotebookRestore} from '#/types/draftActions.ts';
import type {CellSourceView} from '#/types/source.ts';

/*
 * Types.
 */

/** What an install asks of the open notebook's page. */
export type InstallPage = {
  /** The notebook as opened, whose cells a rebuild's restore looks for its focused cell in. */
  readonly notebook: Notebook;
  readonly readNotebook: () => Notebook;
  /** The open notebook's rows, or `undefined` once the store holds another's. */
  readonly readRows: () => readonly CellRow[] | undefined;
  readonly dispatch: EditorDispatch;
  readonly editors: EditorRegistry;
  readonly authoring: () => NotebookAuthoring;
  /** Sets the source of a cell whose editor isn't mounted, as an edit from outside it does. */
  readonly setSource: (row: CellRow, source: string) => void;
  /** The mounted sources editor, which owns the references' live text. */
  readonly readSourcesView: () => CellSourceView | undefined;
  /** Checks the notebook once typing would pause, and saves it. */
  readonly noteCellsChange: () => void;
  readonly listRef: RefObject<HTMLElement | null>;
  readonly mode: NotebookMode;
  readonly changeMode: (mode: NotebookMode) => void;
};

// How the saved cells differ from the live ones, matched by name. `removed` holds the cells the saved
// version lacks or recasts, `replaced` the kept cells' new sources, and `refielded` the kept cells whose
// other fields changed.
type CellChanges = {
  readonly removed: ReadonlySet<string>;
  readonly added: readonly Cell[];
  readonly replaced: ReadonlyMap<string, string>;
  readonly refielded: readonly Cell[];
};

/*
 * Constants.
 */

const SOURCE_EDITOR_SELECTOR = '.cm-content';
const CELL_ROW_SELECTOR = '[data-cell]';
const START_OF_SOURCE = {from: 0, to: 0} as const;

/**
 * How long a rebuild keeps putting the page back at the reader's scroll while its cells grow to their
 * laid-out height and their editors load.
 */
const SCROLL_HOLD_MS = 5_000;

/** A reader's own move, which ends the hold on their scroll. */
const SCROLL_GESTURES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

const LISTEN_EARLY = {capture: true, passive: true} as const;

/**
 * The install of a newer saved version, and a rebuild's restore of the reader's place, applied once
 * after the first layout.
 * @sideEffect The returned install edits the open notebook. The restore scrolls, focuses and changes mode.
 */
export function useSavedInstall(
  page: InstallPage,
  restore: NotebookRestore | undefined
): Pick<DraftNotebookAccess, 'applySaved' | 'readRestore'> {
  useRestore(page, restore);
  return createSavedInstall(page);
}

/** @sideEffect The returned install edits the open notebook. */
export function createSavedInstall(
  page: InstallPage
): Pick<DraftNotebookAccess, 'applySaved' | 'readRestore'> {
  return {
    applySaved: saved => applySaved(page, saved),
    readRestore: () => readRestore(page)
  };
}

/*
 * Helpers.
 */

/**
 * How `saved`'s cells differ from `live`'s. A rename, a changed language or a data cell's changed columns
 * is a removal and an addition. Any other field changes in place.
 */
function computeCellChanges(live: readonly Cell[], saved: readonly Cell[]): CellChanges {
  const liveByName = new Map(live.map(cell => [cell.name, cell]));
  const savedNames = new Set(saved.map(cell => cell.name));
  const isRecast = (cell: Cell): boolean => {
    const before = liveByName.get(cell.name);
    return before !== undefined && checkIsRecast(before, cell);
  };
  const removed = new Set([
    ...live.filter(cell => !savedNames.has(cell.name)).map(cell => cell.name),
    ...saved.filter(isRecast).map(cell => cell.name)
  ]);
  return {
    removed,
    added: saved.filter(cell => !liveByName.has(cell.name) || removed.has(cell.name)),
    replaced: new Map(
      saved
        .filter(cell => {
          const before = liveByName.get(cell.name);
          return before !== undefined && !removed.has(cell.name) && before.source !== cell.source;
        })
        .map(cell => [cell.name, cell.source])
    ),
    refielded: saved.filter(cell => {
      const before = liveByName.get(cell.name);
      return before !== undefined && !removed.has(cell.name) && writeFields(before) !== writeFields(cell);
    })
  };
}

/** Whether `after` is a new cell in `before`'s place: another language, or a data cell's other columns. */
function checkIsRecast(before: Cell, after: Cell): boolean {
  if (before.language !== after.language) {
    return true;
  }
  if (before.language !== 'data' || after.language !== 'data') {
    return false;
  }
  const columns = (cell: DataCell): string => writeStable({key: cell.key, set: cell.set, types: cell.types});
  return columns(before) !== columns(after);
}

/** Whether the open notebook can take `saved` in place: all it fixes at opening is the same in both. */
function checkCanInstall(live: Notebook, saved: Notebook): boolean {
  return writeStable(readFixedAtOpening(live)) === writeStable(readFixedAtOpening(saved));
}

/** @sideEffect Applies `saved` to the open notebook as one batch, unless it answers `rebuild`. */
function applySaved(page: InstallPage, saved: Notebook): 'applied' | 'rebuild' {
  const rows = page.readRows();
  const live = page.readNotebook();
  if (rows === undefined || !checkCanInstall(live, saved)) {
    return 'rebuild';
  }
  const changes = computeCellChanges(live.cells, saved.cells);
  const focused = readFocusedCell(page.listRef.current, CELL_ROW_SELECTOR);
  installCells(page, rows, changes, saved.cells);
  // Read again, since removing a cell the notebook previews drops its preview.
  installNotebookFields(page, page.readNotebook(), saved);
  page.noteCellsChange();
  if (focused !== undefined && changes.removed.has(focused)) {
    passFocus(page, live.cells, saved.cells, focused);
  }
  return 'applied';
}

/**
 * Removes, replaces and adds cells, then puts them in the saved order, each through authoring's own path.
 * @sideEffect Edits the open notebook's cells.
 */
function installCells(
  page: InstallPage,
  rows: readonly CellRow[],
  changes: CellChanges,
  saved: readonly Cell[]
): void {
  const authoring = page.authoring();
  const savedNames = new Set(saved.map(cell => cell.name));
  for (const row of rows.filter(candidate => changes.removed.has(candidate.cell.name))) {
    // A recast cell's new editor takes its name, so what waits for that name waits for the new one.
    if (savedNames.has(row.cell.name)) {
      page.editors.attach(row.cell.name, undefined);
    }
    authoring.drop(row);
  }
  for (const cell of changes.refielded) {
    installFields(page, rows, cell);
  }
  for (const [cellName, source] of changes.replaced) {
    installSource(page, rows, cellName, source);
  }
  for (const cell of changes.added) {
    authoring.insert(page.readRows()?.at(-1)?.id, cell);
    page.dispatch(cellSourceInstalled({name: cell.name, source: cell.source}));
  }
  const names = saved.map(cell => cell.name);
  if (page.readRows()?.some((row, index) => row.cell.name !== names[index]) === true) {
    authoring.order(names);
  }
}

/** @sideEffect Dispatches the cell's `read` parts and other fields as `cell` has them, where they changed. */
function installFields(page: InstallPage, rows: readonly CellRow[], cell: Cell): void {
  const row = rows.find(candidate => candidate.cell.name === cell.name);
  if (row === undefined) {
    return;
  }
  if (writeStable(row.cell.read) !== writeStable(cell.read)) {
    page.dispatch(cellReadPartsChanged({id: row.id, read: cell.read}));
  }
  if (writeFields({...row.cell, read: undefined}) !== writeFields({...cell, read: undefined})) {
    page.dispatch(cellFieldsChanged({id: row.id, cell}));
  }
}

/** @sideEffect Puts `source` in the cell, through its editor when it's mounted, so its listener hears it. */
function installSource(page: InstallPage, rows: readonly CellRow[], cellName: string, source: string): void {
  page.dispatch(cellSourceInstalled({name: cellName, source}));
  const view = page.editors.find(cellName);
  if (view !== undefined) {
    view.replaceSource(source);
    return;
  }
  const row = rows.find(candidate => candidate.cell.name === cellName);
  if (row !== undefined) {
    page.setSource(row, source);
  }
}

/** @sideEffect Dispatches each of the notebook's own fields that changed, and its package pins. */
function installNotebookFields(page: InstallPage, live: Notebook, saved: Notebook): void {
  if (saved.title !== live.title) {
    page.dispatch(titleChanged(saved.title));
  }
  if (saved.summary !== live.summary) {
    page.dispatch(summaryChanged(saved.summary));
  }
  if (saved.preview !== live.preview) {
    page.dispatch(previewChanged(saved.preview));
  }
  if (saved.references !== live.references) {
    const sources = page.readSourcesView();
    if (sources === undefined) {
      page.dispatch(referencesChanged(saved.references));
    } else {
      sources.replaceSource(saved.references);
    }
  }
  const pins = {packages: saved.lock.packages, resolved: saved.lock.resolved};
  if (writeStable(pins) !== writeStable({packages: live.lock.packages, resolved: live.lock.resolved})) {
    page.dispatch(
      packageLockUpdated({
        packages: computeLockReplacement(live.lock.packages, saved.lock.packages),
        resolved: computeLockReplacement(live.lock.resolved, saved.lock.resolved)
      })
    );
  }
}

/**
 * Focus in a cell the install removed goes to the cell now in its place: the one of the same name, else
 * the next that stays, else the previous. It goes there at its start, without scrolling.
 * @sideEffect Focuses a cell's editor and announces the move.
 */
function passFocus(page: InstallPage, live: readonly Cell[], saved: readonly Cell[], removed: string): void {
  const savedNames = new Set(saved.map(cell => cell.name));
  const index = live.findIndex(cell => cell.name === removed);
  const after = live.slice(index + 1).find(cell => savedNames.has(cell.name));
  const before = live.slice(0, index).findLast(cell => savedNames.has(cell.name));
  // A cell recast under its own name keeps the focus, and to the person nothing was removed.
  if (savedNames.has(removed)) {
    page.editors.restoreOnLoad(removed, START_OF_SOURCE);
    return;
  }
  const target = (after ?? before)?.name;
  if (target === undefined) {
    announce(`Cell ${removed} was removed.`);
    return;
  }
  page.editors.restoreOnLoad(target, START_OF_SOURCE);
  announce(`Cell ${removed} was removed, so focus moved to cell ${target}.`);
}

function readRestore(page: InstallPage): NotebookRestore {
  const cellName = readFocusedCell(page.listRef.current, SOURCE_EDITOR_SELECTOR);
  const selection = cellName === undefined ? undefined : page.editors.find(cellName)?.readSelection();
  const focus = cellName === undefined || selection === undefined ? undefined : {cell: cellName, selection};
  return {scrollY: window.scrollY, focus, mode: page.mode};
}

/**
 * Applies a rebuild's restore once the page has laid out in its mode: Preview first, if the reader was
 * in it, then the focus and selection, in a cell that still exists, then the scroll. Its caller calls it
 * after the opening's own effects, so Preview finds the notebook open.
 * @sideEffect Changes mode, scrolls the window and focuses a cell's editor.
 */
function useRestore(page: InstallPage, restore: NotebookRestore | undefined): void {
  const pending = useRef({restore, isModeAsked: false, isFocusAsked: false});
  // The restore lasts until its hold ends, so an effect React closes and reopens holds again.
  const apply = useEffectEvent((): (() => void) | undefined => {
    const wanted = pending.current.restore;
    if (wanted === undefined || (wanted.mode !== page.mode && !pending.current.isModeAsked)) {
      return undefined;
    }
    const focus = wanted.focus;
    if (
      !pending.current.isFocusAsked &&
      focus !== undefined &&
      page.notebook.cells.some(cell => cell.name === focus.cell)
    ) {
      pending.current.isFocusAsked = true;
      page.editors.restoreOnLoad(focus.cell, focus.selection);
    }
    return holdScroll(wanted.scrollY, page.listRef.current, () => {
      pending.current.restore = undefined;
    });
  });
  // Preview prepares the notebook the page holds, which it holds once its opening's effects have run.
  const askMode = useEffectEvent(() => {
    const wanted = pending.current.restore;
    if (wanted !== undefined && wanted.mode !== page.mode) {
      pending.current.isModeAsked = true;
      page.changeMode(wanted.mode);
    }
  });
  useLayoutEffect(() => apply(), [page.mode]);
  useEffect(() => askMode(), []);
}

/**
 * Keeps the window at `top` until the reader moves or the hold ends. A page still laying out is too short
 * to scroll far down it, and an editor loading under focus scrolls its caret into view, so the hold puts
 * the page back whenever the list grows or anything else scrolls it. It calls `onEnd` when the reader
 * moves or the hold ends, and returns how to stop without ending it.
 * @sideEffect Scrolls the window and listens for its scrolls, the list's growth and the reader's gestures.
 */
function holdScroll(top: number, list: HTMLElement | null, onEnd: () => void): () => void {
  const putBack = (): void => {
    if (Math.abs(window.scrollY - top) >= 1) {
      window.scrollTo({top, behavior: 'instant'});
    }
  };
  const observer = new ResizeObserver(putBack);
  const timer = setTimeout(() => end(), SCROLL_HOLD_MS);
  const stop = (): void => {
    observer.disconnect();
    clearTimeout(timer);
    window.removeEventListener('scroll', putBack);
    for (const gesture of SCROLL_GESTURES) {
      window.removeEventListener(gesture, end, LISTEN_EARLY);
    }
  };
  const end = (): void => {
    stop();
    onEnd();
  };
  putBack();
  observer.observe(list ?? document.body);
  window.addEventListener('scroll', putBack, {passive: true});
  for (const gesture of SCROLL_GESTURES) {
    window.addEventListener(gesture, end, LISTEN_EARLY);
  }
  return stop;
}

/** The cell `selector` finds focus in, within `list`, or `undefined` when focus is elsewhere. */
function readFocusedCell(list: HTMLElement | null, selector: string): string | undefined {
  const active = list?.ownerDocument.activeElement ?? null;
  if (list === null || active === null || !list.contains(active) || active.closest(selector) === null) {
    return undefined;
  }
  return active.closest<HTMLElement>(CELL_ROW_SELECTOR)?.dataset.cell;
}

/** What only an opening sets, which nothing applies to an open notebook. */
function readFixedAtOpening(notebook: Notebook): Readonly<Record<string, unknown>> {
  return {frontMatter: notebook.frontMatter, imports: notebook.lock.imports, kept: notebook.lock.kept};
}

/** Each ecosystem's tables as `saved` has them, and an empty one for each it dropped, which removes it. */
function computeLockReplacement(live: Lock['packages'], saved: Lock['packages']): Lock['packages'] {
  return {...Object.fromEntries(Object.keys(live).map(ecosystem => [ecosystem, {}])), ...saved};
}

/** A cell's fields other than its name and source, which install in place. */
function writeFields(cell: Cell): string {
  return writeStable({...cell, name: '', source: ''});
}

/** JSON with every object's keys in order, so two values compare equal however their keys were added. */
function writeStable(value: unknown): string {
  return JSON.stringify(value, (_key, field: unknown) => sortKeys(field));
}

function sortKeys(field: unknown): unknown {
  if (field === null || typeof field !== 'object' || Array.isArray(field)) {
    return field;
  }
  return Object.fromEntries(
    Object.entries(field).toSorted(([first], [second]) => first.localeCompare(second))
  );
}
