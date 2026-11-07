import {EditorState, StateEffect} from '@codemirror/state';
import {showTooltip} from '@codemirror/view';
import {expect, test} from 'vitest';

import {defineTooltipField} from '#/tooltipField.ts';

/*
 * Tests.
 */

test('the final explicit tooltip effect wins over carry and exposes the matching tooltip', () => {
  const set = StateEffect.define<number | undefined>();
  const field = defineTooltipField({
    set,
    carry: (open, transaction) => (transaction.docChanged ? undefined : open),
    show: pos => ({pos, create: () => ({dom: document.createElement('div')})})
  });
  const start = EditorState.create({doc: 'speed', extensions: field});
  const opened = start.update({changes: {from: 0, insert: 'x'}, effects: [set.of(1), set.of(3)]}).state;
  expect(opened.field(field)).toBe(3);
  expect(opened.facet(showTooltip).map(tooltip => tooltip?.pos)).toEqual([3]);

  const closed = opened.update({effects: [set.of(2), set.of(undefined)]}).state;
  expect(closed.field(field)).toBeUndefined();
  expect(closed.facet(showTooltip)).toEqual([null]);
});

test('carry maps an open tooltip across edits without reopening a closed one', () => {
  const set = StateEffect.define<number | undefined>();
  const field = defineTooltipField({
    set,
    carry: (open, transaction) => transaction.changes.mapPos(open),
    show: pos => ({pos, create: () => ({dom: document.createElement('div')})})
  });
  const start = EditorState.create({doc: 'speed', extensions: field});
  expect(start.update({changes: {from: 0, insert: 'x'}}).state.field(field)).toBeUndefined();
  const opened = start.update({effects: set.of(3)}).state;
  expect(opened.update({changes: {from: 0, insert: 'new '}}).state.field(field)).toBe(7);
});
