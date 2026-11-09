import '#/index.css';
import {autocompletion, completionKeymap, completionStatus, startCompletion} from '@codemirror/autocomplete';
import {EditorState} from '@codemirror/state';
import {EditorView, keymap} from '@codemirror/view';
import {getCM} from '@replit/codemirror-vim';
import {expect, onTestFinished, test, vi} from 'vitest';
import {userEvent} from 'vitest/browser';

import {languageKeymap} from '#/languageKeymap.ts';
import {computeVimBindings} from '#/vimBindings.ts';

test('a completion popup takes Escape before Vim, then Vim takes it before app keys', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const applicationEscape = vi.fn(() => true);
  const run = vi.fn(() => true);
  const view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: 'al',
      extensions: [
        autocompletion({
          defaultKeymap: false,
          override: [() => ({from: 0, options: [{label: 'alpha'}, {label: 'alpine'}]})]
        }),
        languageKeymap(completionKeymap),
        computeVimBindings(),
        keymap.of([
          {key: 'Escape', run: applicationEscape},
          {key: 'Mod-Enter', run}
        ])
      ]
    })
  });
  onTestFinished(() => {
    view.destroy();
    host.remove();
  });
  view.focus();
  await userEvent.keyboard('i');
  expect(getCM(view)?.state.vim?.insertMode).toBe(true);
  startCompletion(view);
  await expect.poll(() => completionStatus(view.state)).toBe('active');
  await userEvent.keyboard('{Escape}');
  expect(completionStatus(view.state)).toBeNull();
  expect(getCM(view)?.state.vim?.insertMode).toBe(true);
  await userEvent.keyboard('{Escape}');
  expect(getCM(view)?.state.vim?.insertMode).toBe(false);
  expect(applicationEscape).not.toHaveBeenCalled();
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Meta' : 'Control';
  await userEvent.keyboard(`{${modifier}>}{Enter}{/${modifier}}`);
  expect(run).toHaveBeenCalledOnce();
});

test('language handlers skip composition and prevented events, respect modifiers and fall through only once', () => {
  const host = document.createElement('div');
  document.body.append(host);
  const handled = vi.fn(() => true);
  const declined = vi.fn(() => false);
  const application = vi.fn(() => true);
  const view = new EditorView({
    parent: host,
    state: EditorState.create({
      extensions: [
        languageKeymap([
          {key: 'F2', run: handled},
          {key: 'F3', run: declined}
        ]),
        keymap.of([
          {key: 'F2', run: application},
          {key: 'F3', run: application}
        ])
      ]
    })
  });
  onTestFinished(() => {
    view.destroy();
    host.remove();
  });
  view.focus();
  view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', {key: 'F2', isComposing: true, bubbles: true, cancelable: true})
  );
  const prevented = new KeyboardEvent('keydown', {key: 'F2', bubbles: true, cancelable: true});
  prevented.preventDefault();
  view.contentDOM.dispatchEvent(prevented);
  view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', {key: 'F2', altKey: true, bubbles: true, cancelable: true})
  );
  expect(handled).not.toHaveBeenCalled();
  application.mockClear();
  view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', {key: 'F2', bubbles: true, cancelable: true}));
  expect(handled).toHaveBeenCalledOnce();
  expect(application).not.toHaveBeenCalled();
  view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', {key: 'F3', bubbles: true, cancelable: true}));
  expect(declined).toHaveBeenCalledOnce();
  expect(application).toHaveBeenCalledOnce();
});
