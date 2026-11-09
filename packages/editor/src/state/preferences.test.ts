import {expect, test} from 'vitest';

import {keyBindingsChanged, readStoredKeyBindings, selectKeyBindings} from '#/state/preferences.ts';
import {createEditorStore} from '#/state/store.ts';

test.each([null, undefined, '', 'VIM', 'emacs', {}, ['vim']])(
  'untrusted choice %j keeps standard keys',
  value => {
    expect(readStoredKeyBindings(value)).toBe('standard');
  }
);

test('only supported choices opt into Vim, without sharing server request state', () => {
  expect(readStoredKeyBindings('vim')).toBe('vim');
  expect(readStoredKeyBindings('standard')).toBe('standard');
  const first = createEditorStore();
  const second = createEditorStore();
  first.dispatch(keyBindingsChanged('vim'));
  expect(selectKeyBindings(first.getState())).toBe('vim');
  expect(selectKeyBindings(second.getState())).toBe('standard');
});
