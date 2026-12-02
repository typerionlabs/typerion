import {history, redo, undo} from '@codemirror/commands';
import {EditorState, Transaction} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {expect, onTestFinished, test} from 'vitest';

import {createEditHistoryGroup} from '#/editHistory.ts';
import {applyLinkedEdits, linkedHistory, prepareLinkedHistory} from '#/linkedHistory.ts';

/*
 * Tests.
 */

test('an editor mounted after undo joins the redo branch without replaying the rename', async () => {
  const owner = mount('rate');
  const deferred: {source: string; view: EditorView | undefined} = {source: 'speed', view: undefined};
  const group = createEditHistoryGroup();
  group.join({
    kind: 'external',
    prepare: direction => {
      const expected = direction === 'undo' ? 'speed' : 'rate';
      if (deferred.source !== expected) {
        return undefined;
      }
      return () => {
        deferred.source = direction === 'undo' ? 'rate' : 'speed';
        deferred.view?.dispatch({
          changes: {from: 0, to: deferred.view.state.doc.length, insert: deferred.source},
          annotations: Transaction.addToHistory.of(false)
        });
      };
    }
  });
  applyLinkedEdits(owner, [{from: 0, to: 4, insert: 'speed'}], group);
  undo(owner);
  await expect.poll(() => deferred.source).toBe('rate');
  const reader = mount(deferred.source);
  deferred.view = reader;
  applyLinkedEdits(reader, [], group);
  expect(reader.state.doc.toString()).toBe('rate');
  expect(group.readStatus()).toBe('undone');
  redo(reader);
  await expect
    .poll(() => [owner.state.doc.toString(), reader.state.doc.toString()])
    .toEqual(['speed', 'speed']);
  undo(reader);
  await expect
    .poll(() => [owner.state.doc.toString(), reader.state.doc.toString()])
    .toEqual(['rate', 'rate']);
});

test('successive renames remain separate and restore in reverse order', async () => {
  const owner = mount('rate');
  const reader = mount('rate');
  for (const [from, to] of [
    ['rate', 'speed'],
    ['speed', 'pace']
  ] as const) {
    const group = createEditHistoryGroup();
    for (const view of [owner, reader]) {
      applyLinkedEdits(view, [{from: 0, to: from.length, insert: to}], group);
    }
  }
  undo(reader);
  await expect
    .poll(() => [owner.state.doc.toString(), reader.state.doc.toString()])
    .toEqual(['speed', 'speed']);
  undo(owner);
  await expect
    .poll(() => [owner.state.doc.toString(), reader.state.doc.toString()])
    .toEqual(['rate', 'rate']);
  redo(reader);
  await expect
    .poll(() => [owner.state.doc.toString(), reader.state.doc.toString()])
    .toEqual(['speed', 'speed']);
});

/*
 * Helpers.
 */

/** @sideEffect Mounts and later destroys a real history-bearing editor. */
function mount(source: string): EditorView {
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({doc: source, extensions: [history(), linkedHistory()]}),
    dispatchTransactions: (transactions, current) => {
      if (transactions.every(transaction => prepareLinkedHistory(transaction, () => undefined))) {
        current.update(transactions);
      }
    }
  });
  onTestFinished(() => {
    view.destroy();
    parent.remove();
  });
  return view;
}
