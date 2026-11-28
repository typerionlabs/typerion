/*
 * Signature help: while the cursor is inside a call's arguments, a tooltip shows the function's parameters
 * with the one being typed marked. It opens on `(` and `,`, follows the cursor, and closes once the
 * cursor leaves the call.
 */

import {StateEffect} from '@codemirror/state';
import type {Extension, Transaction} from '@codemirror/state';
import {ViewPlugin} from '@codemirror/view';
import type {EditorView, Tooltip, ViewUpdate} from '@codemirror/view';
import type {Highlighter} from '@lezer/highlight';
import type {CellSignature, CellSignatureHelp, CellSpan} from '@typerionlabs/compiler';

import {dismissDocsOnEscape, renderLanguageDocs} from '#/languageDocs.ts';
import {languageKeymap} from '#/languageKeymap.ts';
import {UNNAMED_EDITOR_KEYS} from '#/shortcuts.ts';
import {defineTooltipField} from '#/tooltipField.ts';
import type {Announce, CellLanguageService} from '#/types/language.ts';

/*
 * Types.
 */

type OpenHelp = {
  readonly help: CellSignatureHelp;
  /** Where the tooltip anchors: the cursor when the help arrived. */
  readonly pos: number;
  /** Whether the help's active parameter still holds where the cursor is now. */
  readonly hasCurrentParameter: boolean;
};

/*
 * Constants.
 */

/** A background source selection must not refresh or announce signature feedback. */
export const QUIET_REVEAL_USER_EVENT = 'select.reveal.quiet';

/** A source a newer saved version put in place. Help about the text it replaced no longer holds. */
export const SOURCE_INSTALL_USER_EVENT = 'install';

/** The class on the tooltip, which the editor's theme styles. */
const SIGNATURE_CLASS = 'cm-typerion-signature';

/** Typing one of these starts or advances a call's arguments. */
const TRIGGER_CHARACTERS: ReadonlySet<string> = new Set(['(', ',', '<']);

/** What separates or nests arguments, so the active parameter can change only across one of these. */
const ARGUMENT_BOUNDARY = /[,()[\]{}<>]/;

const setHelp = StateEffect.define<OpenHelp | undefined>();

/*
 * Helpers.
 */

/** Signature help for a code cell. `Mod-Shift-Space` asks for it anywhere, and Escape dismisses it. */
export function signatureHelp(
  service: CellLanguageService,
  highlighter: Highlighter,
  announce: Announce
): Extension {
  const field = defineTooltipField<OpenHelp>({
    set: setHelp,
    carry: (open, transaction) => {
      if (transaction.isUserEvent(SOURCE_INSTALL_USER_EVENT)) {
        return undefined;
      }
      return {
        help: open.help,
        pos: transaction.changes.mapPos(open.pos),
        hasCurrentParameter: open.hasCurrentParameter && !checkCrossesArgumentBoundary(transaction)
      };
    },
    show: open => computeTooltip(open, highlighter, dismiss)
  });

  const plugin = ViewPlugin.define(view => {
    // One request is in flight at a time. A request made meanwhile waits as the next one, and only the
    // latest is kept, so typing faster than the checker answers never queues stale questions.
    const flight: {
      isInFlight: boolean;
      next: {readonly trigger: string | undefined} | undefined;
      revision: number;
      isDestroyed: boolean;
    } = {
      isInFlight: false,
      next: undefined,
      revision: 0,
      isDestroyed: false
    };

    const send = (triggerCharacter: string | undefined): void => {
      flight.isInFlight = true;
      const {state} = view;
      const revision = flight.revision;
      const offset = state.selection.main.head;
      // Plugins update before the editor's update listeners, which drop the questions an edit made
      // stale. A microtask asks after them, so this one isn't dropped with the rest.
      void Promise.resolve()
        .then(() => service.signatureHelp(state.doc.toString(), offset, triggerCharacter))
        .then(
          help => {
            flight.isInFlight = false;
            if (flight.isDestroyed) {
              return;
            }
            if (flight.next !== undefined) {
              const {trigger} = flight.next;
              flight.next = undefined;
              send(trigger);
              return;
            }
            if (flight.revision !== revision) {
              return;
            }
            if (view.state.doc !== state.doc || view.state.selection.main.head !== offset) {
              // Keep the first help request alive while the author types its arguments.
              send(undefined);
              return;
            }
            const isEmpty = help === undefined || help.signatures.length === 0;
            const open = isEmpty ? undefined : {help, pos: offset, hasCurrentParameter: true};
            view.dispatch({effects: setHelp.of(open)});
            if (!isEmpty) {
              announce(computeAnnouncement(help));
            }
          },
          () => {
            flight.isInFlight = false;
          }
        );
    };

    const request = (triggerCharacter: string | undefined): void => {
      if (flight.isInFlight) {
        // A trigger character outranks a plain cursor move, so it isn't lost to one.
        flight.next = {trigger: triggerCharacter ?? flight.next?.trigger};
        return;
      }
      send(triggerCharacter);
    };

    return {
      update: (update: ViewUpdate) => {
        const isQuiet = update.transactions.some(
          transaction =>
            transaction.isUserEvent(QUIET_REVEAL_USER_EVENT) ||
            transaction.isUserEvent(SOURCE_INSTALL_USER_EVENT)
        );
        if (isQuiet) {
          flight.revision++;
          flight.next = undefined;
          return;
        }
        const typed = readTypedCharacter(update);
        const isOpen = update.state.field(field) !== undefined;
        if (typed !== undefined && TRIGGER_CHARACTERS.has(typed)) {
          request(typed);
        } else if (isOpen && (update.docChanged || update.selectionSet)) {
          // Any other edit or cursor move may change the active parameter or leave the call, which the
          // checker says by answering nothing.
          request(undefined);
        }
      },
      request,
      cancel: () => {
        flight.revision++;
        flight.next = undefined;
      },
      destroy: () => {
        flight.isDestroyed = true;
      }
    };
  });

  const dismiss = (view: EditorView): boolean => {
    view.plugin(plugin)?.cancel();
    if (view.state.field(field) === undefined) {
      return false;
    }
    view.dispatch({effects: setHelp.of(undefined)});
    return true;
  };

  return [
    field,
    plugin,
    languageKeymap([
      {
        key: UNNAMED_EDITOR_KEYS.signature,
        run: view => {
          view.plugin(plugin)?.request(undefined);
          return true;
        }
      },
      {
        key: 'Escape',
        run: dismiss
      }
    ])
  ];
}

/**
 * Whether `transaction` adds or removes an argument boundary, or moves the cursor across one. Until the
 * checker answers again, the cursor may then be in another argument than the help marks.
 */
function checkCrossesArgumentBoundary(transaction: Transaction): boolean {
  if (!transaction.docChanged && transaction.selection === undefined) {
    return false;
  }
  const {startState, state, changes} = transaction;
  const touched: string[] = [];
  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    touched.push(startState.sliceDoc(fromA, toA), inserted.toString());
  });
  const before = changes.mapPos(startState.selection.main.head);
  const after = state.selection.main.head;
  touched.push(state.sliceDoc(Math.min(before, after), Math.max(before, after)));
  return touched.some(text => ARGUMENT_BOUNDARY.test(text));
}

/**
 * The character just typed, when this update was typing. Auto-closed brackets insert a pair, so the
 * character is read from before the cursor rather than from the inserted text.
 */
function readTypedCharacter(update: ViewUpdate): string | undefined {
  if (!update.docChanged || !update.transactions.some(transaction => transaction.isUserEvent('input.type'))) {
    return undefined;
  }
  const head = update.state.selection.main.head;
  return update.state.sliceDoc(head - 1, head);
}

function computeTooltip(
  open: OpenHelp,
  highlighter: Highlighter,
  dismiss: (view: EditorView) => boolean
): Tooltip {
  return {
    pos: open.pos,
    above: true,
    // The tooltip stays put as the cursor moves along the arguments.
    strictSide: true,
    arrow: false,
    create: view => {
      const dom = renderSignatureHelp(open, highlighter);
      dismissDocsOnEscape(dom, () => {
        dismiss(view);
        view.focus();
      });
      return {dom};
    }
  };
}

/**
 * The active signature's label with its active parameter marked, while that still holds, then its docs.
 * Overloads show as a count.
 * @sideEffect Creates DOM elements.
 */
function renderSignatureHelp(open: OpenHelp, highlighter: Highlighter): HTMLElement {
  const {help} = open;
  const signature = help.signatures[help.activeSignature] ?? help.signatures[0];
  const root = renderLanguageDocs(
    signature?.documentation ?? '',
    highlighter,
    `${SIGNATURE_CLASS} cm-typerion-docs`
  );
  if (signature === undefined) {
    return root;
  }
  const label = document.createElement('pre');
  const active = open.hasCurrentParameter ? readActiveParameter(signature) : undefined;
  if (active === undefined) {
    label.textContent = signature.label;
  } else {
    const mark = document.createElement('span');
    mark.className = 'cm-typerion-active-parameter';
    mark.textContent = signature.label.slice(active.from, active.to);
    label.append(signature.label.slice(0, active.from), mark, signature.label.slice(active.to));
  }
  if (help.signatures.length > 1) {
    const count = document.createElement('span');
    count.className = 'cm-typerion-overloads';
    count.textContent = ` (${help.activeSignature + 1} of ${help.signatures.length})`;
    label.append(count);
  }
  root.prepend(label);
  return root;
}

/** The active signature and, when the cursor is on one, its parameter, as one sentence for a live region. */
function computeAnnouncement(help: CellSignatureHelp): string {
  const signature = help.signatures[help.activeSignature] ?? help.signatures[0];
  if (signature === undefined) {
    return '';
  }
  const active = readActiveParameter(signature);
  const parameter = active === undefined ? '' : `, on ${signature.label.slice(active.from, active.to)}`;
  return `${signature.label}${parameter}`;
}

function readActiveParameter(signature: CellSignature): CellSpan | undefined {
  return signature.activeParameter === undefined
    ? undefined
    : signature.parameters[signature.activeParameter];
}
