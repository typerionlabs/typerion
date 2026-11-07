import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {expect, onTestFinished, test, vi} from 'vitest';
import {userEvent} from 'vitest/browser';

import {symbolRename} from '#/symbolRename.ts';
import type {CellLanguageService} from '#/types/language.ts';

/*
 * Tests.
 */

test('F2 links a refusal to the field and announces it through only the shared live region', async () => {
  const rename = vi.fn().mockResolvedValueOnce('class is reserved.').mockResolvedValueOnce(undefined);
  const announce = vi.fn();
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: 'speed',
      selection: {anchor: 2},
      extensions: symbolRename({rename} as unknown as CellLanguageService, announce)
    })
  });
  onTestFinished(() => {
    view.destroy();
    parent.remove();
  });
  view.focus();
  await userEvent.keyboard('{F2}');
  const input = await vi.waitFor(() => {
    const found = parent.querySelector<HTMLInputElement>('input');
    expect(found).toBe(document.activeElement);
    return found!;
  });
  expect(input.value).toBe('speed');
  await userEvent.fill(input, 'class');
  await userEvent.keyboard('{Enter}');

  await vi.waitFor(() => expect(input.getAttribute('aria-invalid')).toBe('true'));
  const status = document.getElementById(input.getAttribute('aria-describedby') ?? '');
  expect(status?.textContent).toBe('class is reserved.');
  expect(status?.hasAttribute('role')).toBe(false);
  expect(status?.hasAttribute('aria-live')).toBe(false);
  expect(announce.mock.calls).toEqual([['class is reserved.']]);

  await userEvent.fill(input, 'pace');
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(parent.querySelector('input')).toBeNull());
  expect(rename).toHaveBeenLastCalledWith('speed', 0, 'pace');
  expect(announce.mock.calls).toEqual([['class is reserved.'], ['Renamed speed to pace.']]);
  expect(document.activeElement).toBe(view.contentDOM);
});

test('F2 does not treat a number as a renameable symbol', async () => {
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: '123',
      selection: {anchor: 1},
      extensions: symbolRename({} as CellLanguageService, vi.fn())
    })
  });
  onTestFinished(() => {
    view.destroy();
    parent.remove();
  });
  view.focus();
  await userEvent.keyboard('{F2}');

  expect(parent.querySelector('input')).toBeNull();
});
