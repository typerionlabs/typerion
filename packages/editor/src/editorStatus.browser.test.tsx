import '#/index.css';
import {EditorView} from '@codemirror/view';
import axe from 'axe-core';
import {Provider} from 'react-redux';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {CellEditor} from '#/CellEditor.tsx';
import {EditorKeyboardHint, EDITOR_EXIT_HINT} from '#/EditorKeyboardHint.tsx';
import {keyBindingsChanged} from '#/state/preferences.ts';
import {createEditorStore} from '#/state/store.ts';

const CASES = (['ts', 'py', 'r', 'lua', 'sql', 'md'] as const).flatMap(language =>
  (['standard', 'vim'] as const).flatMap(keys => [320, 390].map(width => ({language, keys, width})))
);
const SOURCE = 'one\ntwo';
const HEIGHT = 844;

test.each(CASES)(
  '$language with $keys keys at $width px shows its exit only for keyboard use without moving content',
  async testCase => {
    const {language, keys, width} = testCase;
    await page.viewport(width, HEIGHT);
    const store = createEditorStore();
    store.dispatch(keyBindingsChanged(keys));
    const screen = await render(
      <Provider store={store}>
        <EditorKeyboardHint />
        <input aria-label="Before editor" />
        <CellEditor
          cell={{name: 'status', language, source: SOURCE}}
          readSource={() => SOURCE}
          problems={[]}
          checkedSource={undefined}
          links={{
            onSourceChange: () => undefined,
            onRun: () => undefined,
            languageService: undefined,
            onViewChange: () => undefined
          }}
        />
        <input aria-label="After editor" />
      </Provider>
    );
    const editor = screen.getByRole('textbox', {name: 'Source of cell status'});
    await expect.element(editor).toBeVisible();
    const host = editor.element().closest('[data-cell-editor]')!;
    const after = screen.getByRole('textbox', {name: 'After editor'});
    const hint = screen.getByText(EDITOR_EXIT_HINT, {exact: true});
    const mode = host.querySelector<HTMLElement>('[data-editor-vim-mode]')!;
    await userEvent.click(editor);
    await expect.element(hint).not.toBeInTheDocument();
    await expect.element(editor).toHaveAccessibleDescription(/Tab indents.*Escape, then Tab/);
    if (keys === 'vim') {
      await expect.poll(() => mode.textContent).toBe('--NORMAL--');
      await userEvent.keyboard('i');
      await expect.poll(() => mode.textContent).toBe('--INSERT--');
    }
    await userEvent.keyboard('x');
    await expect.element(hint).not.toBeInTheDocument();
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(hint).not.toBeInTheDocument();
    const before = host.getBoundingClientRect().toJSON();
    const nextBefore = after.element().getBoundingClientRect().toJSON();
    await userEvent.keyboard('{Tab}');
    await expect.element(editor).toHaveFocus();
    await expect.element(hint).toBeVisible();
    expect(host.getBoundingClientRect().toJSON()).toEqual(before);
    expect(after.element().getBoundingClientRect().toJSON()).toEqual(nextBefore);
    expect(hint.element().closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
    expect(hint.element().getAttribute('aria-hidden')).toBe('true');
    if (keys === 'vim') {
      const hintBox = hint.element().getBoundingClientRect();
      const modeBox = mode.getBoundingClientRect();
      const rowBox = mode.parentElement!.getBoundingClientRect();
      if (modeBox.top < rowBox.bottom) {
        expect(modeBox.right).toBeLessThanOrEqual(hintBox.left);
        expect(modeBox.bottom).toBe(hintBox.bottom);
      } else {
        expect(modeBox.top).toBeGreaterThanOrEqual(hintBox.bottom);
      }
    }
    if (language === 'ts' || language === 'md') {
      expect((await axe.run(screen.container)).violations).toEqual([]);
    }
    await userEvent.keyboard('{Escape}');
    await expect.element(hint).not.toBeInTheDocument();
    if (keys === 'vim') {
      expect(mode.textContent).toBe('--NORMAL--');
    }
    await assertDismissalAfterGrace(testCase, editor.element() as HTMLElement, host);
    await userEvent.keyboard('{Tab}');
    await expect.element(after).toHaveFocus();
    await expect.element(mode).not.toBeVisible();
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect.element(editor).toHaveFocus();
    await expect.element(hint).toBeVisible();
    await userEvent.click(after);
    await expect.element(hint).not.toBeInTheDocument();
    await userEvent.click(editor);
    await expect.element(hint).not.toBeInTheDocument();
  }
);

async function assertDismissalAfterGrace(
  {language, keys, width}: (typeof CASES)[number],
  editor: HTMLElement,
  host: Element
): Promise<void> {
  if (language !== 'ts' || keys !== 'standard' || width !== 320) {
    return;
  }
  // Expiring the escape grace must not reset a dismissal within this focus session.
  EditorView.findFromDOM(editor)!.setTabFocusMode(false);
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(editor);
  expect(host.querySelector('[data-keyboard-hint]')).toBeNull();
  await userEvent.keyboard('{Escape}');
}
