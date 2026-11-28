/*
 * Renaming a symbol from the editor: `F2`, or the cursor hover's Rename button on a touch screen, opens a
 * field at the symbol. Enter renames it wherever the notebook uses it. Escape or Tab closes the field and
 * returns to the code, and a click elsewhere closes it too. A refusal, such as a reserved word, shows in
 * the field and is announced.
 */

import {StateEffect, StateField} from '@codemirror/state';
import type {Extension} from '@codemirror/state';
import {showTooltip} from '@codemirror/view';
import type {EditorView} from '@codemirror/view';

import {languageKeymap} from '#/languageKeymap.ts';
import {watchPopupFocus} from '#/popupFocus.ts';
import {computeEditorKey, SHORTCUTS} from '#/shortcuts.ts';
import type {Announce, CellLanguageService} from '#/types/language.ts';

/*
 * Types.
 */

/** The open field: the symbol's span and its name. */
type OpenRename = {readonly from: number; readonly to: number; readonly name: string};

/*
 * Constants.
 */

/** Opens the field at an offset, or closes it with `undefined`. */
const setRename = StateEffect.define<number | undefined>();

const RENAME_CLASS = 'cm-typerion-rename';

/** A name a rename can start from: a letter, `_` or `$`, then word characters. */
const SYMBOL_START = /^[A-Za-z_$]/;

const statusIds = {next: 0};

/*
 * Helpers.
 */

/**
 * Opens the rename field at the symbol around `offset`, for a button outside the editor's keymap.
 * @sideEffect Dispatches to `view`.
 */
export function openRenameAt(view: EditorView, offset: number): void {
  view.dispatch({effects: setRename.of(offset)});
}

/** Renames the symbol at the cursor with `F2`. */
export function symbolRename(service: CellLanguageService, announce: Announce): Extension {
  const field = StateField.define<OpenRename | undefined>({
    create: () => undefined,
    update: (open, transaction) => {
      const effect = transaction.effects.findLast(candidate => candidate.is(setRename));
      if (effect !== undefined) {
        return effect.value === undefined
          ? undefined
          : readSymbol(transaction.state.doc.toString(), effect.value);
      }
      return transaction.docChanged ? undefined : open;
    },
    provide: current =>
      showTooltip.from(current, open =>
        open === undefined
          ? null
          : {
              pos: open.from,
              end: open.to,
              above: false,
              create: view => {
                const dismiss = (): void => {
                  if (view.state.field(field, false) !== undefined) {
                    view.dispatch({effects: setRename.of(undefined)});
                  }
                };
                const dom = renderField(open, view, {service, announce, dismiss});
                return {dom, destroy: watchPopupFocus(dom, view, dismiss)};
              }
            }
      )
  });
  return [
    field,
    languageKeymap([
      {
        key: computeEditorKey(SHORTCUTS.rename),
        run: view => {
          openRenameAt(view, view.state.selection.main.head);
          return true;
        }
      }
    ])
  ];
}

/** The identifier around `offset`, or `undefined` when there is none to rename. */
function readSymbol(source: string, offset: number): OpenRename | undefined {
  const before = /[\w$]*$/.exec(source.slice(0, offset))?.[0] ?? '';
  const after = /^[\w$]*/.exec(source.slice(offset))?.[0] ?? '';
  const name = before + after;
  return SYMBOL_START.test(name)
    ? {from: offset - before.length, to: offset + after.length, name}
    : undefined;
}

/**
 * The field: its label, the name to edit, and a line for a refusal.
 * @sideEffect Creates DOM elements, and focuses the field once it is in the page.
 */
function renderField(
  open: OpenRename,
  view: EditorView,
  {
    service,
    announce,
    dismiss
  }: {
    readonly service: CellLanguageService;
    readonly announce: Announce;
    /** Closes the field, if it's still open. */
    readonly dismiss: () => void;
  }
): HTMLElement {
  const form = document.createElement('form');
  form.className = RENAME_CLASS;
  const label = document.createElement('label');
  label.textContent = `Rename ${open.name} to`;
  const input = document.createElement('input');
  input.value = open.name;
  input.spellcheck = false;
  input.autocapitalize = 'off';
  input.setAttribute('autocomplete', 'off');
  label.append(input);
  const status = document.createElement('p');
  status.id = `cm-typerion-rename-status-${++statusIds.next}`;
  // A rename's edits close the field already when they touch this cell, and focus returns to the code
  // either way, rather than to the page the field left.
  const close = (): void => {
    dismiss();
    view.focus();
  };
  form.addEventListener('submit', event => {
    event.preventDefault();
    const newName = input.value.trim();
    status.textContent = 'Renaming…';
    status.removeAttribute('data-tone');
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    void service.rename(view.state.doc.toString(), open.from, newName).then(refusal => {
      if (refusal === undefined) {
        announce(`Renamed ${open.name} to ${newName}.`);
        close();
        return;
      }
      status.textContent = refusal;
      status.dataset.tone = 'error';
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', status.id);
      announce(refusal);
      input.focus();
    });
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  form.append(label, status);
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
  return form;
}
