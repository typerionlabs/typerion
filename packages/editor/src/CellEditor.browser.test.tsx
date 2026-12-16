import '#/index.css';
import {EditorView} from '@codemirror/view';
import {readNotebookFile} from '@typerionlabs/format';
import {useEffect} from 'react';
import {Provider} from 'react-redux';
import {beforeEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {CellEditor} from '#/CellEditor.tsx';
import {EditorKeyboardHint, EDITOR_KEYBOARD_HINT_ID} from '#/EditorKeyboardHint.tsx';
import {createEditorRegistry} from '#/editorRegistry.ts';
import type {EditorRegistry} from '#/editorRegistry.ts';
import {readFirstCellExample} from '#/firstCellExample.ts';
import {cellAdded, cellRemoved, notebookLaidOut} from '#/state/notebook.ts';
import {keyBindingsChanged} from '#/state/preferences.ts';
import {createEditorStore} from '#/state/store.ts';
import type {CellEditorLinks} from '#/types/source.ts';

/*
 * Constants.
 */

const SOURCE = 'const first = 1;\nexport const target = 2;';
const LABEL = 'Source of cell deferred';
const OFF_SCREEN_PX = 10_000;
const DESKTOP_WIDTH = 1280;

/*
 * Tests.
 */

beforeEach(async () => {
  window.scrollTo(0, 0);
  await settleViewport();
});

test('40 cells still mount off-screen editors immediately without taking focus', async () => {
  const {screen} = await renderDeferredEditor(40);
  await expect.element(screen.getByRole('textbox', {name: LABEL})).toBeInTheDocument();
  expect(document.activeElement).not.toBe(screen.getByRole('textbox', {name: LABEL}).element());
});

test('41 cells leave off-screen source alone until its row approaches the viewport', async () => {
  const {screen} = await renderDeferredEditor(41);
  await settleViewport();
  await expect.element(screen.getByRole('region', {name: LABEL})).toBeInTheDocument();
  screen.getByRole('article').element().scrollIntoView({block: 'center'});
  const editor = screen.getByRole('textbox', {name: LABEL});
  await expect.element(editor).toBeVisible();
  expect(document.activeElement).not.toBe(editor.element());
});

test.each([40, 41])('a %i-cell opening counts the notebook laid out in its parent effect', async count => {
  await import('#/cellEditorView.ts');
  const store = createEditorStore();
  const notebook = makeNotebook(count);
  const registry = createEditorRegistry();
  function Opening() {
    useEffect(() => {
      store.dispatch(notebookLaidOut({id: 'deferred', openingId: 'opening', notebook}));
    }, []);
    return (
      <article data-cell="deferred" style={{marginTop: OFF_SCREEN_PX}}>
        <CellEditor
          cell={{name: 'deferred', language: 'ts', source: SOURCE}}
          readSource={() => SOURCE}
          problems={[]}
          checkedSource={undefined}
          links={makeLinks(registry, 'deferred')}
        />
      </article>
    );
  }
  const screen = await render(
    <Provider store={store}>
      <Opening />
    </Provider>
  );
  onTestFinished(() => window.scrollTo(0, 0));
  await settleViewport();
  const role = count === 40 ? 'textbox' : 'region';
  await expect.element(screen.getByRole(role, {name: LABEL})).toBeInTheDocument();
});

test('shrinking to 40 mounts deferred source and later growth keeps its document and undo history', async () => {
  const {screen, store} = await renderDeferredEditor(41);
  await settleViewport();
  await expect.element(screen.getByRole('region', {name: LABEL})).toBeInTheDocument();
  const row = store.getState().notebook.rows.entities['cell-40']!;
  store.dispatch(cellRemoved({id: row.id, name: row.cell.name}));
  const editor = screen.getByRole('textbox', {name: LABEL});
  await expect.element(editor).toBeInTheDocument();
  const content = editor.element() as HTMLElement;
  await userEvent.click(editor);
  await userEvent.keyboard('x');
  const view = EditorView.findFromDOM(content)!;
  const edited = view.state.doc.toString();
  store.dispatch(cellAdded({afterId: undefined, cell: row.cell}));
  await settleViewport();
  expect(editor.element()).toBe(content);
  expect(view.state.doc.toString()).toBe(edited);
  await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
  expect(view.state.doc.toString()).toBe(SOURCE);
});

test.each(['focus', 'pointerdown'] as const)('an off-screen stand-in mounts on %s', async arrival => {
  const {screen} = await renderDeferredEditor(41);
  await settleViewport();
  const standIn = screen.getByRole('region', {name: LABEL}).element() as HTMLElement;
  if (arrival === 'focus') {
    standIn.focus({preventScroll: true});
  } else {
    standIn.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
  }
  const editor = screen.getByRole('textbox', {name: LABEL});
  await expect.element(editor).toBeInTheDocument();
  if (arrival === 'focus') {
    await expect.element(editor).toHaveFocus();
  }
});

test.each(['key', 'paste'] as const)(
  'an off-screen %s creates an editor and lands in its source',
  async arrival => {
    const {screen} = await renderDeferredEditor(41);
    await settleViewport();
    const standIn = screen.getByRole('region', {name: LABEL}).element();
    if (arrival === 'key') {
      standIn.dispatchEvent(new KeyboardEvent('keydown', {key: 'x', bubbles: true, cancelable: true}));
    } else {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'pasted ');
      standIn.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles: true, cancelable: true}));
    }
    const editor = screen.getByRole('textbox', {name: LABEL});
    await expect.element(editor).toBeInTheDocument();
    const view = EditorView.findFromDOM(editor.element() as HTMLElement)!;
    expect(view.state.doc.toString()).toBe(`${arrival === 'key' ? 'x' : 'pasted '}${SOURCE}`);
  }
);

test('a registry reveal creates the editor and shows its selected span', async () => {
  const {screen, registry} = await renderDeferredEditor(41);
  await settleViewport();
  await expect.element(screen.getByRole('region', {name: LABEL})).toBeInTheDocument();
  const from = SOURCE.indexOf('target');
  registry.reveal('deferred', {from, to: from + 'target'.length});
  const editor = screen.getByRole('textbox', {name: LABEL});
  await expect.element(editor).toHaveFocus();
  const view = EditorView.findFromDOM(editor.element() as HTMLElement)!;
  expect(view.state.selection.main.from).toBe(from);
  expect(view.state.selection.main.to).toBe(from + 'target'.length);
  await expect.poll(() => view.coordsAtPos(from)?.top).toBeGreaterThanOrEqual(0);
  await expect.poll(() => view.coordsAtPos(from)?.bottom).toBeLessThan(window.innerHeight);
});

test('Vim j reaches a distant stand-in and keeps its entry column and focus', async () => {
  const store = makeStore(41);
  store.dispatch(keyBindingsChanged('vim'));
  const registry = createEditorRegistry();
  const screen = await render(
    <Provider store={store}>
      <CellEditor
        cell={{name: 'first', language: 'ts', source: 'const first = 1;'}}
        readSource={() => 'const first = 1;'}
        problems={[]}
        checkedSource={undefined}
        links={makeLinks(registry, 'first')}
      />
      <article data-cell="deferred" style={{marginTop: OFF_SCREEN_PX}}>
        <CellEditor
          cell={{name: 'deferred', language: 'ts', source: SOURCE}}
          readSource={() => SOURCE}
          problems={[]}
          checkedSource={undefined}
          links={makeLinks(registry, 'deferred')}
        />
      </article>
    </Provider>
  );
  onTestFinished(() => window.scrollTo(0, 0));
  await expect.element(screen.getByRole('region', {name: LABEL})).toBeInTheDocument();
  const first = screen.getByRole('textbox', {name: 'Source of cell first'});
  await expect.element(first).toBeInTheDocument();
  await expect.poll(() => screen.container.querySelector('[aria-busy="true"]')).toBeNull();
  await userEvent.click(first);
  await userEvent.keyboard('0llj');
  const editor = screen.getByRole('textbox', {name: LABEL});
  await expect.element(editor).toHaveFocus();
  const view = EditorView.findFromDOM(editor.element() as HTMLElement)!;
  expect(view.state.selection.main.head).toBe(2);
});

test.each(['ts', 'py', 'r'] as const)(
  '%s offers source without content, accepts it with Tab, and never runs it',
  async language => {
    const {screen, source, onRun} = await renderExample(language);
    const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
    await expect.element(editor).toBeVisible();
    const content = editor.element() as HTMLElement;
    const view = EditorView.findFromDOM(content)!;
    expect(view.state.doc.toString()).toBe('');
    expect(source.current).toBe('');
    expect(screen.container.querySelector('[data-example-ghost]')?.getAttribute('aria-hidden')).toBe('true');
    await userEvent.click(editor);
    await userEvent.keyboard('{Tab}');
    expect(source.current).toBe(readFirstCellExample(language));
    const {anchor, head} = view.state.selection.main;
    expect(anchor).toBe(view.state.doc.length);
    expect(head).toBe(anchor);
    await expect.element(editor).toHaveFocus();
    expect(onRun).not.toHaveBeenCalled();
    await expect.element(screen.getByRole('button', {name: 'Use this example'})).not.toBeInTheDocument();
  }
);

test('typing dismisses the offer permanently, even after deleting all content', async () => {
  const {screen, source} = await renderExample('ts');
  const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
  await expect.element(editor).toBeVisible();
  await userEvent.click(editor);
  await userEvent.keyboard('x');
  expect(source.current).toBe('x');
  expect(screen.container.querySelector('[data-example-ghost]')).toBeNull();
  await userEvent.keyboard('{Backspace}');
  expect(source.current).toBe('');
  expect(screen.container.querySelector('[data-example-ghost]')).toBeNull();
});

test('Escape then Tab leaves the editor and keeps the untouched offer', async () => {
  const {screen, source} = await renderExample('ts');
  const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
  await expect.element(editor).toBeVisible();
  await expect
    .element(editor)
    .toHaveAccessibleDescription(/Escape, then Tab leaves the editor.*Tab accepts it/);
  await expect.element(editor).not.toHaveAccessibleDescription(/Tab indents/);
  await userEvent.click(editor);
  await userEvent.keyboard('{Escape}{Tab}');
  await expect.element(screen.getByRole('textbox', {name: 'After editor'})).toHaveFocus();
  expect(source.current).toBe('');
  expect(screen.container.querySelector('[data-example-ghost]')).not.toBeNull();
});

test('a fine pointer offers Tab on the Vim mode line, with no button and no extra row', async () => {
  // Wide enough that the example's longest line fits unwrapped, as the accepted code shows it.
  const {innerWidth, innerHeight} = window;
  await page.viewport(DESKTOP_WIDTH, innerHeight);
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  const {screen, source} = await renderExample('ts', 'vim');
  const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
  await expect.element(editor).toBeVisible();
  await expect.poll(() => screen.container.querySelector('[aria-busy="true"]')).toBeNull();
  await expect
    .element(screen.getByRole('button', {name: 'Use this example', includeHidden: true}))
    .not.toBeVisible();
  expect(screen.getByRole('note').element().getBoundingClientRect().height).toBe(0);
  const hint = screen.container.querySelector<HTMLElement>('[data-example-key-hint]')!;
  expect(hint.textContent).toBe('Tab to use');
  expect(hint.closest('[aria-hidden="true"]')).not.toBeNull();
  await userEvent.click(editor);
  const mode = screen.container.querySelector<HTMLElement>('[data-editor-vim-mode]')!;
  await expect.poll(() => mode.textContent).toBe('--NORMAL--');
  const hintBox = hint.getBoundingClientRect();
  expect(hintBox.bottom).toBe(mode.getBoundingClientRect().bottom);
  expect(hintBox.right).toBe(mode.parentElement!.getBoundingClientRect().right - readCodeInset(hint));
  expect(getComputedStyle(hint).font).toBe(getComputedStyle(mode).font);
  expect(getComputedStyle(hint).color).toBe(getComputedStyle(mode).color);
  const host = editor.element().closest('[data-cell-editor]')!;
  const before = host.getBoundingClientRect().toJSON();
  await userEvent.keyboard('{Tab}');
  expect(source.current).toBe(readFirstCellExample('ts'));
  expect(hint.isConnected).toBe(false);
  expect(host.getBoundingClientRect().toJSON()).toEqual(before);
  const vimView = EditorView.findFromDOM(editor.element() as HTMLElement)!;
  expect(vimView.state.selection.main.empty).toBe(true);
  expect(vimView.state.selection.main.head).toBe(vimView.state.doc.length);
});

test.each(['standard', 'vim'] as const)(
  'with %s keys the status line keeps the code padding below the last line',
  async keys => {
    const {screen} = await renderExample('ts', keys);
    const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
    await expect.element(editor).toBeVisible();
    await userEvent.click(editor);
    await userEvent.keyboard('{Tab}');
    const content = editor.element() as HTMLElement;
    const lines = content.querySelectorAll('.cm-line');
    const lastLine = lines[lines.length - 1]!.getBoundingClientRect();
    const status = screen.container.querySelector('[data-editor-status]')!.getBoundingClientRect();
    expect(status.top - lastLine.bottom).toBe(Number.parseFloat(getComputedStyle(content).paddingTop));
  }
);

test('every modifier advertised by the editor description runs without editing the source', async () => {
  const {screen, source, onRun} = await renderExample('ts');
  const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
  await expect.element(editor).toBeVisible();
  await userEvent.fill(editor, SOURCE);
  const description = document.getElementById(EDITOR_KEYBOARD_HINT_ID)!;
  const modifiers = [...description.textContent.matchAll(/Command|Control/g)].map(match =>
    match[0] === 'Command' ? 'Meta' : 'Control'
  );
  expect(modifiers).not.toEqual([]);
  for (const modifier of modifiers) {
    onRun.mockClear();
    await userEvent.keyboard(`{${modifier}>}{Enter}{/${modifier}}`);
    expect(onRun).toHaveBeenCalledOnce();
    expect(source.current).toBe(SOURCE);
  }
});

test('typing keeps the focus description quiet and unchanged', async () => {
  const {screen} = await renderExample('ts');
  const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
  await expect.element(editor).toBeVisible();
  await userEvent.click(editor);
  await userEvent.keyboard('x');
  await expect.element(editor).toHaveAccessibleDescription(/Tab indents.*Escape, then Tab/);
  const description = document.getElementById(EDITOR_KEYBOARD_HINT_ID)!;
  expect(description.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  const announce = vi.fn();
  const observer = new MutationObserver(announce);
  onTestFinished(() => observer.disconnect());
  observer.observe(description, {subtree: true, childList: true, characterData: true});
  observer.observe(editor.element(), {attributes: true, attributeFilter: ['aria-describedby']});
  await userEvent.keyboard('abc');
  expect(observer.takeRecords()).toEqual([]);
  expect(announce).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

/** @sideEffect Renders an empty editor and follows its actual source changes. */
async function renderExample(language: 'ts' | 'py' | 'r', keys: 'standard' | 'vim' = 'standard') {
  const source = {current: ''};
  const onRun = vi.fn();
  const store = createEditorStore();
  store.dispatch(keyBindingsChanged(keys));
  const screen = await render(
    <Provider store={store}>
      <EditorKeyboardHint />
      <CellEditor
        cell={{name: 'first', language, source: ''}}
        readSource={() => source.current}
        problems={[]}
        checkedSource={undefined}
        example={() => undefined}
        links={{
          onSourceChange: next => {
            source.current = next;
          },
          onRun,
          languageService: undefined,
          onViewChange: () => undefined
        }}
      />
      <input aria-label="After editor" />
    </Provider>
  );
  return {screen, source, onRun};
}

function readCodeInset(element: Element): number {
  return Number.parseFloat(getComputedStyle(element.parentElement!).paddingInlineEnd);
}

/** @sideEffect Mounts an off-screen editor backed by a notebook's actual cell count. */
async function renderDeferredEditor(count: number) {
  // Warm the module so the off-screen assertion cannot pass merely because an eager import was slow.
  await import('#/cellEditorView.ts');
  const registry = createEditorRegistry();
  const store = makeStore(count);
  const screen = await render(
    <Provider store={store}>
      <article data-cell="deferred" style={{marginTop: OFF_SCREEN_PX}}>
        <CellEditor
          cell={{name: 'deferred', language: 'ts', source: SOURCE}}
          readSource={() => SOURCE}
          problems={[]}
          checkedSource={undefined}
          links={makeLinks(registry, 'deferred')}
        />
      </article>
    </Provider>
  );
  onTestFinished(() => window.scrollTo(0, 0));
  return {screen, registry, store};
}

function makeStore(count: number) {
  const notebook = makeNotebook(count);
  const store = createEditorStore();
  store.dispatch(notebookLaidOut({id: 'deferred', openingId: 'opening', notebook}));
  return store;
}

function makeNotebook(count: number) {
  return readNotebookFile(
    `---\ntyperion: 1\ntitle: Deferred editors\nsummary: ''\n---\n\n${Array.from({length: count}, (_, index) => `\`\`\`ts {#cell-${index}}\nconst value = ${index};\n\`\`\``).join('\n\n')}`
  ).notebook!;
}

function makeLinks(registry: EditorRegistry, name: string): CellEditorLinks {
  return {
    onSourceChange: () => undefined,
    onRun: () => undefined,
    languageService: undefined,
    onViewChange: view => registry.attach(name, view),
    subscribeToReveals: listener => registry.subscribeToReveals(name, listener)
  };
}

/** @sideEffect Waits for native intersection delivery after layout. */
async function settleViewport(): Promise<void> {
  const {promise, resolve} = createDeferred<void>();
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  await promise;
}
