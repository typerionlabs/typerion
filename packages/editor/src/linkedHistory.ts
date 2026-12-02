import {invertedEffects, isolateHistory, redo, undo} from '@codemirror/commands';
import {StateEffect} from '@codemirror/state';
import type {Extension, Transaction} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import type {CellEdit} from '@typerionlabs/compiler';

import type {EditHistoryGroup, EditHistoryMember, HistoryDirection} from '#/editHistory.ts';
import type {Announce} from '#/types/language.ts';

/*
 * Types.
 */

type LinkedStep = {
  readonly group: EditHistoryGroup;
  readonly member: EditHistoryMember;
  readonly direction: HistoryDirection;
};

/*
 * Constants.
 */

const linkedStep = StateEffect.define<LinkedStep>();
const joiningViews = new WeakSet<EditorView>();

/*
 * Helpers.
 */

/** Keeps a workspace rename separate from typing.
 * @sideEffect The extension restores linked cell histories.
 */
export function linkedHistory(): Extension {
  return [
    invertedEffects.of(transaction =>
      transaction.effects
        .filter(effect => effect.is(linkedStep))
        .map(effect =>
          linkedStep.of({...effect.value, direction: effect.value.direction === 'undo' ? 'redo' : 'undo'})
        )
    ),
    EditorView.updateListener.of(update => {
      if (joiningViews.has(update.view)) {
        return;
      }
      for (const transaction of update.transactions) {
        if (transaction.isUserEvent('undo') || transaction.isUserEvent('redo')) {
          const step = transaction.effects.find(effect => effect.is(linkedStep))?.value;
          if (step !== undefined) {
            queueMicrotask(() => step.group.restore());
          }
        }
      }
    })
  ];
}

/**
 * History commands bypass transaction filters, so linked undo is checked at dispatch instead.
 * @sideEffect Prepares the other editors' transactions and announces a conflicting newer edit.
 */
export function prepareLinkedHistory(transaction: Transaction, announce: Announce): boolean {
  if (!transaction.isUserEvent('undo') && !transaction.isUserEvent('redo')) {
    return true;
  }
  const step = transaction.effects.find(effect => effect.is(linkedStep))?.value;
  if (step === undefined || step.group.prepare(step.member, step.direction)) {
    return true;
  }
  announce('Undo newer edits in the other renamed cells first.');
  return false;
}

/** Applies a rename as one isolated entry shared by all participating editors.
 * @sideEffect Dispatches to `view` and registers its history with `group`.
 */
export function applyLinkedEdits(
  view: EditorView,
  edits: readonly CellEdit[],
  group: EditHistoryGroup
): void {
  const member: EditHistoryMember = {
    kind: 'editor',
    prepare: direction => {
      const pending: {transaction: Transaction | undefined} = {transaction: undefined};
      const command = direction === 'undo' ? undo : redo;
      command({
        state: view.state,
        dispatch: transaction => {
          pending.transaction = transaction;
        }
      });
      const transaction = pending.transaction;
      if (
        transaction?.effects.some(effect => effect.is(linkedStep) && effect.value.group === group) !== true
      ) {
        return undefined;
      }
      return () => view.dispatch(transaction);
    }
  };
  group.join(member);
  view.dispatch({
    changes: [...edits],
    effects: linkedStep.of({group, member, direction: 'redo'}),
    annotations: isolateHistory.of('full'),
    userEvent: 'input.rename'
  });
  if (group.readStatus() === 'undone') {
    joiningViews.add(view);
    try {
      undo({state: view.state, dispatch: transaction => view.update([transaction])});
    } finally {
      joiningViews.delete(view);
    }
  }
}
