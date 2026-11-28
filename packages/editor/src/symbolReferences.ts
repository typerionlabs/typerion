/*
 * Finding a symbol's references from the editor: `Shift-F12`, or the cursor hover's Find references
 * button on a touch screen, lists every place the notebook uses the symbol under it. Picking one jumps
 * there, as go to definition does. Tab moves on from the rows to the cells the closing line names, and
 * Shift-Tab from the first of them back to the row it left. Escape, Tab past the last name, or Shift-Tab
 * from a row closes the list and returns to the code, and a click elsewhere closes it too.
 */

import {Facet, StateEffect} from '@codemirror/state';
import type {Extension} from '@codemirror/state';
import {ViewPlugin} from '@codemirror/view';
import type {EditorView} from '@codemirror/view';
import {computeReaderParts} from '@typerionlabs/compiler';
import type {UnfollowedReader} from '@typerionlabs/compiler';

import {languageKeymap} from '#/languageKeymap.ts';
import {watchPopupFocus} from '#/popupFocus.ts';
import {computeEditorKey, SHORTCUTS} from '#/shortcuts.ts';
import {defineTooltipField} from '#/tooltipField.ts';
import type {Announce, CellLanguageService, SymbolReference, SymbolReferences} from '#/types/language.ts';
import {link} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

type ReferencesConfig = {readonly service: CellLanguageService; readonly announce: Announce};

type TabDirection = 'forward' | 'backward';

/** The open list: where it sits, and what it shows once the checker answers. */
type OpenReferences = {
  readonly at: number;
  readonly answer:
    | {readonly kind: 'finding'}
    | {readonly kind: 'found'; readonly found: SymbolReferences}
    | {readonly kind: 'refused'; readonly reason: string};
};

/*
 * Constants.
 */

/** Opens the list at an offset with its answer, or closes it with `undefined`. */
const setReferences = StateEffect.define<OpenReferences | undefined>();

const REFERENCES_CLASS = 'cm-typerion-references';

const UNLISTED_CLASS = 'cm-typerion-references-unlisted';

/** Under a list with an R cell in it, which shows only where the cell first reads the name. */
const FIRST_READ_NOTE =
  "An R cell is listed once, where it first reads the name. Uses inside it aren't followed.";

/** The list's rows, apart from the cells its closing line names. */
const ROW_BUTTONS = 'ul button';

const NAME_BUTTONS = `.${UNLISTED_CLASS} button`;

const referencesLifetime = ViewPlugin.define(() => ({
  isActive: true,
  destroy() {
    this.isActive = false;
  }
}));

const referencesConfig = Facet.define<ReferencesConfig, ReferencesConfig | undefined>({
  combine: values => values[0]
});

/** The keys that move between a list's entries, by how far. */
const STEPS: Readonly<Record<string, 1 | -1>> = {ArrowDown: 1, ArrowUp: -1};

const referencesField = defineTooltipField<OpenReferences>({
  set: setReferences,
  carry: (open, transaction) => (transaction.docChanged ? undefined : open),
  show: open => ({
    pos: open.at,
    above: false,
    create: view => {
      const dom = renderList(open, view);
      return {dom, destroy: watchPopupFocus(dom, view, () => dismiss(view))};
    }
  })
});

/*
 * Helpers.
 */

/**
 * Lists the references of the symbol at `offset`, for a button outside the editor's keymap.
 * @sideEffect Opens the list, and asks the checker for its entries.
 */
export function openReferencesAt(view: EditorView, offset: number): void {
  const config = view.state.facet(referencesConfig);
  if (config === undefined) {
    return;
  }
  const lifetime = view.plugin(referencesLifetime);
  const finding: OpenReferences = {at: offset, answer: {kind: 'finding'}};
  view.dispatch({effects: setReferences.of(finding)});
  void config.service.findReferences(view.state.doc.toString(), offset).then(answer => {
    const open = view.state.field(referencesField, false);
    if (lifetime?.isActive !== true || open !== finding) {
      return;
    }
    const isRefused = typeof answer === 'string';
    view.dispatch({
      effects: setReferences.of({
        at: offset,
        answer: isRefused ? {kind: 'refused', reason: answer} : {kind: 'found', found: answer}
      })
    });
    config.announce(isRefused ? answer : describeFound(answer));
  });
}

/** Lists the references of the symbol at the cursor with `Shift-F12`. */
export function symbolReferences(service: CellLanguageService, announce: Announce): Extension {
  return [
    referencesLifetime,
    referencesField,
    referencesConfig.of({service, announce}),
    languageKeymap([
      {
        key: computeEditorKey(SHORTCUTS.references),
        run: view => {
          openReferencesAt(view, view.state.selection.main.head);
          return true;
        }
      },
      {
        key: 'Escape',
        run: view => {
          if (view.state.field(referencesField) === undefined) {
            return false;
          }
          dismiss(view);
          return true;
        }
      }
    ])
  ];
}

/** @sideEffect Closes the list in `view`, if it's open. */
function dismiss(view: EditorView): void {
  if (view.state.field(referencesField, false) === undefined) {
    return;
  }
  view.dispatch({effects: setReferences.of(undefined)});
}

/** "3 references to `rows`", as the list's heading says and a screen reader hears. */
function describeCount(found: SymbolReferences): string {
  const count = found.references.length;
  return `${count} ${count === 1 ? 'reference' : 'references'} to ${found.name}`;
}

/**
 * What a screen reader hears once the list opens: its count, the note on R cells when one is listed, then
 * the line naming the unlisted cells.
 */
function describeFound(found: SymbolReferences): string {
  const line = computeUnlistedLine(found)
    .map(part => (typeof part === 'string' ? part : part.cell))
    .join('');
  const note = checkHasFirstRead(found) ? FIRST_READ_NOTE : '';
  return [describeCount(found), note, line].filter(part => part !== '').join('. ');
}

/**
 * The line under the list, as text and the cells it names in notebook order: "The R cells `a` and `b`
 * also read this name, but this search can't list where." It's empty when every reader is listed.
 */
function computeUnlistedLine(found: SymbolReferences): readonly (string | UnfollowedReader)[] {
  const {subject, named} = computeReaderParts(found.unlisted);
  if (named.length === 0) {
    return [];
  }
  const names = named.flatMap((reader, index) => [computeSeparator(index, named.length), reader]);
  const verb = named.length === 1 ? 'reads' : 'read';
  return [`${subject} `, ...names, ` also ${verb} this name, but this search can't list where.`];
}

/** What comes before the name at `index` in a list of `count`: nothing, a comma, or "and". */
function computeSeparator(index: number, count: number): string {
  if (index === 0) {
    return '';
  }
  return index === count - 1 ? ' and ' : ', ';
}

/**
 * The list: a heading, then a button for each reference, by cell and line, with the line's code.
 * @sideEffect Creates DOM elements, and focuses the first entry once it is in the page.
 */
function renderList(open: OpenReferences, view: EditorView): HTMLElement {
  const root = document.createElement('div');
  root.className = REFERENCES_CLASS;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'References');
  root.tabIndex = -1;
  const focus: {row: HTMLElement | undefined} = {row: undefined};
  root.addEventListener('focusin', event => {
    if (event.target instanceof HTMLElement && event.target.matches(ROW_BUTTONS)) {
      focus.row = event.target;
    }
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Tab') {
      const target = computeTabTarget(root, event.shiftKey ? 'backward' : 'forward', focus.row);
      if (target !== undefined) {
        // Ahead of the popup's own Tab, which would close the list.
        event.preventDefault();
        event.stopImmediatePropagation();
        target.focus();
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss(view);
      view.focus();
      return;
    }
    const step = STEPS[event.key];
    if (step === undefined) {
      return;
    }
    event.preventDefault();
    const buttons = [...root.querySelectorAll<HTMLButtonElement>(ROW_BUTTONS)];
    const index = buttons.findIndex(button => button === root.ownerDocument.activeElement);
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  });
  const heading = document.createElement('p');
  if (open.answer.kind !== 'found') {
    heading.textContent = open.answer.kind === 'finding' ? 'Finding references…' : open.answer.reason;
    root.setAttribute('aria-label', heading.textContent);
    root.append(heading);
    return root;
  }
  const {found} = open.answer;
  heading.textContent = describeCount(found);
  root.setAttribute('aria-label', heading.textContent);
  const list = document.createElement('ul');
  const service = view.state.facet(referencesConfig)?.service;
  for (const reference of found.references) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.append(renderEntry(reference));
    button.setAttribute('aria-label', `${describePlace(reference)}: ${reference.text}`);
    button.addEventListener('click', () => {
      dismiss(view);
      service?.revealReference(reference);
    });
    item.append(button);
    list.append(item);
  }
  root.append(heading, list, renderFirstReadNote(found), renderUnlisted(found, view));
  requestAnimationFrame(() => {
    if (root.isConnected) {
      (root.querySelector('button') ?? root).focus();
    }
  });
  return root;
}

/**
 * Where Tab goes among the closing line's names: from a row to the first, from one name to the next,
 * and from the first back to `lastRow`. None where Tab leaves the list.
 */
function computeTabTarget(
  root: HTMLElement,
  direction: TabDirection,
  lastRow: HTMLElement | undefined
): HTMLElement | undefined {
  const names = [...root.querySelectorAll<HTMLButtonElement>(NAME_BUTTONS)];
  const index = names.findIndex(name => name === root.ownerDocument.activeElement);
  if (index === -1) {
    return direction === 'forward' ? names[0] : undefined;
  }
  if (direction === 'forward') {
    return names[index + 1];
  }
  if (index > 0) {
    return names[index - 1];
  }
  return lastRow ?? root.querySelector<HTMLElement>(ROW_BUTTONS) ?? undefined;
}

/**
 * The line naming the cells the list can't place, each name a link that shows that cell from its top.
 * They follow the rows in Tab order, and the arrow keys stay on the rows.
 * @sideEffect Creates DOM elements.
 */
function renderUnlisted(found: SymbolReferences, view: EditorView): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const parts = computeUnlistedLine(found);
  if (parts.length === 0) {
    return fragment;
  }
  const line = document.createElement('p');
  line.className = UNLISTED_CLASS;
  const service = view.state.facet(referencesConfig)?.service;
  for (const part of parts) {
    if (typeof part === 'string') {
      line.append(part);
      continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = link({variant: 'prose'});
    button.setAttribute('aria-label', `Cell ${part.cell}`);
    const name = document.createElement('code');
    name.textContent = part.cell;
    button.append(name);
    button.addEventListener('click', () => {
      dismiss(view);
      service?.revealCell(part.cell);
    });
    line.append(button);
  }
  fragment.append(line);
  return fragment;
}

/**
 * The note under a list with an R cell in it, or nothing.
 * @sideEffect Creates DOM elements.
 */
function renderFirstReadNote(found: SymbolReferences): DocumentFragment {
  const fragment = document.createDocumentFragment();
  if (checkHasFirstRead(found)) {
    const note = document.createElement('p');
    note.textContent = FIRST_READ_NOTE;
    fragment.append(note);
  }
  return fragment;
}

/** Where a reference sits, as a screen reader hears it: "highs, line 4", or "trend, R cell, line 2". */
function describePlace(reference: SymbolReference): string {
  return reference.scope === 'cell'
    ? `${reference.cellName}, R cell, line ${reference.line}`
    : `${reference.cellName}, line ${reference.line}`;
}

function checkHasFirstRead(found: SymbolReferences): boolean {
  return found.references.some(reference => reference.scope === 'cell');
}

/**
 * An entry's face: the cell's name as its heading, the line beside it, quieter, and the line's code under
 * them with the name itself marked as the editor marks a selection.
 * @sideEffect Creates DOM elements.
 */
function renderEntry(reference: SymbolReference): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const heading = document.createElement('span');
  heading.className = 'cm-typerion-references-place';
  const name = document.createElement('span');
  name.textContent = reference.cellName;
  const line = document.createElement('span');
  line.className = 'cm-typerion-references-line';
  line.textContent = reference.scope === 'cell' ? `R cell, line ${reference.line}` : `line ${reference.line}`;
  heading.append(name, line);
  const code = document.createElement('code');
  const {from, to} = reference.match;
  const matched = document.createElement('mark');
  matched.textContent = reference.text.slice(from, to);
  code.append(reference.text.slice(0, from), matched, reference.text.slice(to));
  fragment.append(heading, code);
  return fragment;
}
