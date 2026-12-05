/*
 * A newer saved version installed into the open notebook in place, through the paths the person's own
 * edits take, so what it leaves alone keeps its outputs, controls and undo. A version the open notebook
 * can't take answers `rebuild`, and the page reopens on it, holding the reader where they were.
 */

import type {Cell, DataCell, Lock, Notebook} from '@typerionlabs/format';
import {isDataCell} from '@typerionlabs/format/languages';
import {announce} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useLayoutEffect, useRef} from 'react';
import type {RefObject} from 'react';

import type {NotebookAuthoring} from '#/cellAuthoring.ts';
import {ADD_CELL_ROW_SELECTOR} from '#/CellList.tsx';
import {CELL_NAME_BUTTON_SELECTOR} from '#/CellNameEditor.tsx';
import {useChangeMarker} from '#/changeMarks.ts';
import type {ChangeMarker} from '#/changeMarks.ts';
import type {EditorRegistry} from '#/editorRegistry.ts';
import {rememberCellLanguage} from '#/newNotebook.ts';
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
import type {ChangeAuthor} from '#/types/host.ts';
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
  /** Runs executable renewals only after the complete saved install commits. */
  readonly onRenewed: (cellNames: readonly string[]) => void;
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

/** Where focus goes from a removed cell: a cell's source or the name in its heading, or the add row. */
type FocusTarget =
  | {readonly place: 'source' | 'name'; readonly cellName: string}
  | {readonly place: 'add-row'};

type FieldAction = ReturnType<typeof cellReadPartsChanged | typeof cellFieldsChanged>;

type NotebookFieldAction = ReturnType<
  typeof titleChanged | typeof summaryChanged | typeof previewChanged | typeof packageLockUpdated
>;

// Every change an install makes, worked out before the first is applied. Rows are the live ones as
// planned, which the commit runs against in the same task.
type InstallPlan = {
  /** Rows to drop, in order. A recast row frees its name for the new cell of that name. */
  readonly dropped: readonly {readonly row: CellRow; readonly isRecast: boolean}[];
  /** The changed `read` parts and other fields of cells that stay. */
  readonly fields: readonly FieldAction[];
  readonly replaced: readonly {readonly row: CellRow; readonly source: string}[];
  readonly added: readonly Cell[];
  readonly renewed: readonly string[];
  /** Every cell whose source or fields the install changes, or that it adds, in the saved order. */
  readonly changed: readonly string[];
  /** The saved order, or `undefined` when the rows will already be in it. */
  readonly order: readonly string[] | undefined;
  /** The notebook's own fields that changed, and its Sources text when that changed. */
  readonly notebook: {
    readonly actions: readonly NotebookFieldAction[];
    readonly references: string | undefined;
  };
  /** The focused cell's name when the install drops it, and where focus goes. */
  readonly focus: {readonly removed: string; readonly to: FocusTarget} | undefined;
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
  const marker = useChangeMarker(page.dispatch);
  return createSavedInstall(page, marker);
}

/** @sideEffect The returned install edits the open notebook, and marks what it changed through `marker`. */
export function createSavedInstall(
  page: InstallPage,
  marker: ChangeMarker
): Pick<DraftNotebookAccess, 'applySaved' | 'readRestore'> {
  return {
    applySaved: (saved, by) => applySaved(page, saved, {marker, by}),
    readRestore: () => readRestore(page)
  };
}

/*
 * Hooks.
 */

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
    if (!pending.current.isFocusAsked && focus !== undefined) {
      pending.current.isFocusAsked = true;
      restoreFocus(page, focus);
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

/*
 * Helpers.
 */

/**
 * Keeps the window at `top` until the reader moves or the hold ends. A page still laying out is too short
 * to scroll far down it, and an editor loading under focus scrolls its caret into view, so the hold puts
 * the page back whenever the list grows or anything else scrolls it. It calls `onEnd` when the reader
 * moves or the hold ends, and returns how to stop without ending it.
 * @sideEffect Scrolls the window and listens for its scrolls, the list's growth and the reader's gestures.
 */
export function holdScroll(top: number, list: HTMLElement | null, onEnd: () => void): () => void {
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

/**
 * How `saved`'s cells differ from `live`'s. A rename, a changed language or a data cell's changed columns
 * is a removal and an addition. Any other field changes in place.
 */
function computeCellChanges(live: readonly Cell[], saved: readonly Cell[]): CellChanges {
  const liveByName = new Map(live.map(cell => [cell.name, cell]));
  const savedNames = new Set(saved.map(cell => cell.name));
  const computeIsRecast = (cell: Cell): boolean => {
    const before = liveByName.get(cell.name);
    return before !== undefined && checkIsRecast(before, cell);
  };
  const removed = new Set([
    ...live.filter(cell => !savedNames.has(cell.name)).map(cell => cell.name),
    ...saved.filter(computeIsRecast).map(cell => cell.name)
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
  if (!isDataCell(before) || !isDataCell(after)) {
    return false;
  }
  const columns = (cell: DataCell): string => writeStable({key: cell.key, set: cell.set, types: cell.types});
  return columns(before) !== columns(after);
}

/** Whether the open notebook can take `saved` in place: all it fixes at opening is the same in both. */
function checkCanInstall(live: Notebook, saved: Notebook): boolean {
  return writeStable(readFixedAtOpening(live)) === writeStable(readFixedAtOpening(saved));
}

/**
 * @sideEffect Applies `saved` to the open notebook as one batch, unless it answers `rebuild`, and with
 * `credit.by`, marks the cells it changed.
 */
function applySaved(
  page: InstallPage,
  saved: Notebook,
  credit: {readonly marker: ChangeMarker; readonly by: ChangeAuthor | undefined}
): 'applied' | 'rebuild' {
  const rows = page.readRows();
  if (rows === undefined) {
    return 'rebuild';
  }
  const focused = readFocusedCell(page.listRef.current, CELL_ROW_SELECTOR);
  const plan = planInstall(page.readNotebook(), rows, focused, saved);
  if (plan === 'rebuild') {
    return 'rebuild';
  }
  commitInstall(page, plan);
  if (credit.by !== undefined) {
    credit.marker.mark(plan.changed, credit.by);
  }
  return 'applied';
}

/**
 * Every change that takes the open notebook from `live` to `saved`, or `rebuild` when it can't take
 * `saved` in place. It changes nothing, so a refusal leaves the notebook exactly as it was.
 */
function planInstall(
  live: Notebook,
  rows: readonly CellRow[],
  focused: string | undefined,
  saved: Notebook
): InstallPlan | 'rebuild' {
  if (!checkCanInstall(live, saved)) {
    return 'rebuild';
  }
  const changes = computeCellChanges(live.cells, saved.cells);
  const savedNames = new Set(saved.cells.map(cell => cell.name));
  const byName = new Map(rows.map(row => [row.cell.name, row]));
  const kept = rows.filter(row => !changes.removed.has(row.cell.name));
  const order = saved.cells.map(cell => cell.name);
  const orderAfterAdding = [...kept.map(row => row.cell.name), ...changes.added.map(cell => cell.name)];
  const isInOrder = orderAfterAdding.every((name, index) => name === order[index]);
  const fields = changes.refielded.flatMap(cell => planFields(byName.get(cell.name), cell));
  const changed = new Set([
    ...changes.replaced.keys(),
    ...changes.refielded.map(cell => cell.name),
    ...changes.added.map(cell => cell.name)
  ]);
  const renewed = new Set([
    ...changes.replaced.keys(),
    ...changes.added.map(cell => cell.name),
    ...fields.flatMap(action => (cellFieldsChanged.match(action) ? [action.payload.cell.name] : []))
  ]);
  return {
    dropped: rows
      .filter(row => changes.removed.has(row.cell.name))
      .map(row => ({row, isRecast: savedNames.has(row.cell.name)})),
    fields,
    replaced: [...changes.replaced].flatMap(([cellName, source]) => {
      const row = byName.get(cellName);
      return row === undefined ? [] : [{row, source}];
    }),
    added: changes.added,
    renewed: Array.from(renewed),
    changed: order.filter(name => changed.has(name)),
    order: isInOrder ? undefined : order,
    notebook: planNotebookFields(live, saved, changes.removed),
    focus: planFocus(live.cells, savedNames, changes.removed, focused)
  };
}

/**
 * Applies `plan` through authoring's own paths. Each step takes what the plan worked out, so none can
 * refuse on the notebook's data.
 * @sideEffect Edits the open notebook, and moves focus when the plan drops the focused cell.
 */
function commitInstall(page: InstallPage, plan: InstallPlan): void {
  commitCells(page, plan);
  for (const action of plan.notebook.actions) {
    page.dispatch(action);
  }
  if (plan.notebook.references !== undefined) {
    installReferences(page, plan.notebook.references);
  }
  page.noteCellsChange();
  if (plan.renewed.length > 0) {
    page.onRenewed(plan.renewed);
  }
  if (plan.focus !== undefined) {
    passFocus(page, plan.focus);
  }
}

/** @sideEffect Drops, refields, replaces, adds and orders the open notebook's cells as `plan` says. */
function commitCells(page: InstallPage, plan: InstallPlan): void {
  const authoring = page.authoring();
  for (const {row, isRecast} of plan.dropped) {
    // A recast cell's new editor takes its name, so what waits for that name waits for the new one.
    if (isRecast) {
      rememberRecastLanguage(row.cell, plan.added);
      page.editors.attach(row.cell.name, undefined);
    }
    authoring.drop(row);
  }
  for (const action of plan.fields) {
    page.dispatch(action);
  }
  for (const {row, source} of plan.replaced) {
    installSource(page, row, source);
  }
  for (const cell of plan.added) {
    authoring.insert(page.readRows()?.at(-1)?.id, cell);
    page.dispatch(cellSourceInstalled({name: cell.name, source: cell.source}));
  }
  if (plan.order !== undefined) {
    authoring.order(plan.order);
  }
}

/** @sideEffect Keeps an explicit language change for the next notebook. */
function rememberRecastLanguage(before: Cell, added: readonly Cell[]): void {
  const replacement = added.find(cell => cell.name === before.name);
  if (replacement !== undefined && replacement.language !== before.language) {
    rememberCellLanguage(replacement.language);
  }
}

/** The actions that give `row`'s cell `cell`'s `read` parts and other fields, where they changed. */
function planFields(row: CellRow | undefined, cell: Cell): readonly FieldAction[] {
  if (row === undefined) {
    return [];
  }
  const isReadChanged = writeStable(row.cell.read) !== writeStable(cell.read);
  const isOtherChanged =
    writeFields({...row.cell, read: undefined}) !== writeFields({...cell, read: undefined});
  const actions: FieldAction[] = [];
  if (isReadChanged) {
    actions.push(cellReadPartsChanged({id: row.id, read: cell.read}));
  }
  if (isOtherChanged) {
    actions.push(cellFieldsChanged({id: row.id, cell}));
  }
  return actions;
}

/**
 * The actions for each of the notebook's own fields `saved` changes, and its package pins. Dropping a
 * cell the notebook previews clears its preview, so the preview compares with what is left after the drops.
 */
function planNotebookFields(
  live: Notebook,
  saved: Notebook,
  removed: ReadonlySet<string>
): InstallPlan['notebook'] {
  const isPreviewDropped = live.preview !== undefined && removed.has(live.preview);
  const previewAfterDrops = isPreviewDropped ? undefined : live.preview;
  const pins = {packages: saved.lock.packages, resolved: saved.lock.resolved};
  const isPinsChanged =
    writeStable(pins) !== writeStable({packages: live.lock.packages, resolved: live.lock.resolved});
  const actions: NotebookFieldAction[] = [];
  if (saved.title !== live.title) {
    actions.push(titleChanged(saved.title));
  }
  if (saved.summary !== live.summary) {
    actions.push(summaryChanged(saved.summary));
  }
  if (saved.preview !== previewAfterDrops) {
    actions.push(previewChanged(saved.preview));
  }
  if (isPinsChanged) {
    actions.push(
      packageLockUpdated({
        packages: computeLockReplacement(live.lock.packages, saved.lock.packages),
        resolved: computeLockReplacement(live.lock.resolved, saved.lock.resolved)
      })
    );
  }
  const references = saved.references === live.references ? undefined : saved.references;
  return {actions, references};
}

/** The focused cell and where its focus goes, when `removed` holds it. */
function planFocus(
  live: readonly Cell[],
  savedNames: ReadonlySet<string>,
  removed: ReadonlySet<string>,
  focused: string | undefined
): InstallPlan['focus'] {
  if (focused === undefined || !removed.has(focused)) {
    return undefined;
  }
  return {removed: focused, to: computeFocusTarget(live, savedNames, focused)};
}

/**
 * Where focus goes from `removed`, a focused cell `saved` drops: its own source when it's recast under its
 * name, else wherever focus leaves a removed cell for.
 */
function computeFocusTarget(
  live: readonly Cell[],
  savedNames: ReadonlySet<string>,
  removed: string
): FocusTarget {
  if (savedNames.has(removed)) {
    return {place: 'source', cellName: removed};
  }
  return computeRemovedFocus(
    live.map(cell => cell.name),
    savedNames,
    removed
  );
}

/** @sideEffect Puts `source` in the cell, through its editor when it's mounted, so its listener hears it. */
function installSource(page: InstallPage, row: CellRow, source: string): void {
  page.dispatch(cellSourceInstalled({name: row.cell.name, source}));
  const view = page.editors.find(row.cell.name);
  if (view !== undefined) {
    view.replaceSource(source);
    return;
  }
  page.setSource(row, source);
}

/** @sideEffect Puts `references` in the Sources editor when it's mounted, and in the notebook when not. */
function installReferences(page: InstallPage, references: string): void {
  const sources = page.readSourcesView();
  if (sources === undefined) {
    page.dispatch(referencesChanged(references));
    return;
  }
  sources.replaceSource(references);
}

/**
 * Focus in a cell the install removed goes where the plan says. A cell recast under its own name keeps it
 * in its source, since to the person nothing was removed.
 * @sideEffect Focuses a cell's name or editor, or the add row, and announces the move.
 */
function passFocus(page: InstallPage, focus: NonNullable<InstallPlan['focus']>): void {
  if (focus.to.place === 'source') {
    page.editors.restoreOnLoad(focus.to.cellName, START_OF_SOURCE);
    return;
  }
  moveFocus(page.listRef.current, focus.removed, focus.to);
}

function readRestore(page: InstallPage): NotebookRestore {
  const cellName = readFocusedCell(page.listRef.current, SOURCE_EDITOR_SELECTOR);
  const selection = cellName === undefined ? undefined : page.editors.find(cellName)?.readSelection();
  const cellNames = page.readNotebook().cells.map(cell => cell.name);
  const focus =
    cellName === undefined || selection === undefined ? undefined : {cell: cellName, selection, cellNames};
  return {scrollY: window.scrollY, focus, mode: page.mode};
}

/** The cell `selector` finds focus in, within `list`, or `undefined` when focus is elsewhere. */
function readFocusedCell(list: HTMLElement | null, selector: string): string | undefined {
  const active = list?.ownerDocument.activeElement ?? null;
  if (list === null || active === null || !list.contains(active) || active.closest(selector) === null) {
    return undefined;
  }
  return active.closest<HTMLElement>(CELL_ROW_SELECTOR)?.dataset.cell;
}

/**
 * Puts focus back where the rebuild's restore says, in its cell when that's still there. A cell that's gone
 * passes focus on as an install does.
 * @sideEffect Focuses a cell's editor, name or the add row, and announces a move.
 */
function restoreFocus(page: InstallPage, focus: NonNullable<NotebookRestore['focus']>): void {
  const names = new Set(page.notebook.cells.map(cell => cell.name));
  if (names.has(focus.cell)) {
    page.editors.restoreOnLoad(focus.cell, focus.selection);
    return;
  }
  moveFocus(page.listRef.current, focus.cell, computeRemovedFocus(focus.cellNames, names, focus.cell));
}

/**
 * Where focus goes from `removed`, a cell that's gone: the name of the next cell in `cellNames` that
 * stays, else the previous, else the row that adds a cell. A key meant for the removed cell then changes
 * no source.
 */
function computeRemovedFocus(
  cellNames: readonly string[],
  keptNames: ReadonlySet<string>,
  removed: string
): FocusTarget {
  const index = cellNames.indexOf(removed);
  const after = cellNames.slice(index + 1).find(cellName => keptNames.has(cellName));
  const before = cellNames.slice(0, Math.max(index, 0)).findLast(cellName => keptNames.has(cellName));
  const target = after ?? before;
  return target === undefined ? {place: 'add-row'} : {place: 'name', cellName: target};
}

/**
 * @sideEffect Focuses `to` without scrolling, and announces that `removed` is gone and where focus went.
 * @throws When the page shows no place `to` names, which every notebook in Edit has.
 */
function moveFocus(
  list: HTMLElement | null,
  removed: string,
  to: Exclude<FocusTarget, {place: 'source'}>
): void {
  if (to.place === 'add-row') {
    const add = list?.parentElement?.querySelector<HTMLElement>(`${ADD_CELL_ROW_SELECTOR} button`);
    if (add === null || add === undefined) {
      throw new Error('The notebook shows no row to add a cell.');
    }
    add.focus({preventScroll: true});
    announce(`Cell ${removed} was removed.`);
    return;
  }
  focusCellName(list, to.cellName);
  announce(`Cell ${removed} was removed, so focus moved to cell ${to.cellName}.`);
}

/**
 * @sideEffect Focuses the name in cell `cellName`'s heading, without scrolling.
 * @throws When the cell shows no name, which every cell in Edit has.
 */
function focusCellName(list: HTMLElement | null, cellName: string): void {
  const row = list?.querySelector(`[data-cell="${CSS.escape(cellName)}"]`);
  const name = row?.querySelector<HTMLElement>(CELL_NAME_BUTTON_SELECTOR);
  if (name === null || name === undefined) {
    throw new Error(`Cell ${cellName} shows no name to take focus.`);
  }
  name.focus({preventScroll: true});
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
