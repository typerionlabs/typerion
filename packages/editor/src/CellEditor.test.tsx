import '#/index.css';
import {cursorCharRight} from '@codemirror/commands';
import {EditorView} from '@codemirror/view';
import type {CellSignatureHelp} from '@typerionlabs/compiler';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {CellEditor} from '#/CellEditor.tsx';
import type {CellEditorLanguage} from '#/cellEditorView.ts';
import type * as EditorModule from '#/cellEditorView.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {EditorKeyboardHint} from '#/EditorKeyboardHint.tsx';
import {createEditorRegistry} from '#/editorRegistry.ts';
import {searchNoNodes} from '#/host.fixture.ts';
import {createNotebookLanguage} from '#/notebookLanguage.ts';
import {createEditorStore} from '#/state/store.ts';
import type {CellEditorLinks} from '#/types/source.ts';
import {moveToNeighborCell} from '#/vimCells.ts';

// The hoisted load barrier must exist before static imports can request the real editor module.
const editorLoading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  return {gate: createDeferred<void>(), state: {requested: false}};
});

vi.mock('#/cellEditorView.ts', async original => {
  editorLoading.state.requested = true;
  await editorLoading.gate.promise;
  return original<typeof EditorModule>();
});

/*
 * Constants.
 */

const SOURCE = 'const a: string = 1;';
const LANGUAGE_TIMEOUT_MS = 60_000;

const PHONE_WIDTH = 390;

/** An editor whose notebook asks and hears nothing. */
const IDLE_LINKS: CellEditorLinks = {
  onSourceChange: () => undefined,
  onRun: () => undefined,
  languageService: undefined,
  onViewChange: () => undefined
};

const PHONE_HEIGHT = 844;

const PROBLEM: CellProblem = {
  from: 6,
  to: 7,
  line: 1,
  column: 7,
  severity: 'error',
  message: "Type 'number' is not assignable to type 'string'.",
  code: 'TS2322',
  isTypeError: true
};

/*
 * Tests.
 */

test('late code, Vim and BibTeX editors retain spans while the newest sources request owns focus', async () => {
  onTestFinished(() => editorLoading.gate.resolve());
  const source = 'const first = 1;\nexport const target = 2;';
  const cells = [
    ...['focus-pending', 'vim-pending'].map(name => ({name, language: 'ts' as const, source})),
    {name: 'references', language: 'bibtex' as const, source: '@article{target, title={A measured result}}'}
  ];
  const registry = createEditorRegistry();
  const screen = await render(
    <Provider store={createEditorStore()}>
      {cells.map(cell => (
        <CellEditor
          key={cell.name}
          cell={cell}
          readSource={() => cell.source}
          problems={[]}
          checkedSource={undefined}
          links={{...IDLE_LINKS, onViewChange: view => registry.attach(cell.name, view)}}
        />
      ))}
      <CellEditor
        cell={{name: 'empty-text', language: 'md', source: ''}}
        readSource={() => ''}
        problems={[]}
        checkedSource={undefined}
        links={IDLE_LINKS}
      />
    </Provider>
  );
  await expect.poll(() => editorLoading.state.requested).toBe(true);
  await document.fonts.ready;
  const emptyText = screen.getByLabelText('Source of cell empty-text');
  const emptyHost = emptyText.element().closest('[data-cell-editor]')!;
  const emptyHeight = emptyHost.getBoundingClientRect().height;
  const ordinary = screen.getByLabelText('Source of cell focus-pending').element() as HTMLElement;
  const vim = screen.getByLabelText('Source of cell vim-pending');
  await expect.element(vim).toHaveAttribute('data-editor-stand-in', '');
  await userEvent.click(ordinary);
  const from = source.indexOf('target');
  const to = from + 'target'.length;
  expect(registry.reveal('focus-pending', {from, to})).toBe('waiting');
  expect(moveToNeighborCell(ordinary, 'next', {unit: 'character', index: 0})).toBe(true);
  await expect.element(vim).toHaveFocus();
  expect(registry.reveal('vim-pending', {from, to})).toBe('waiting');
  expect(registry.find('focus-pending')).toBeUndefined();
  expect(registry.find('vim-pending')).toBeUndefined();
  const references = screen.getByLabelText('Notebook sources');
  await userEvent.click(references);
  const referenceSource = cells[2]!.source;
  const referenceFrom = referenceSource.indexOf('target');
  expect(registry.reveal('references', {from: referenceFrom, to: referenceFrom + 'target'.length})).toBe(
    'waiting'
  );
  expect(registry.find('references')).toBeUndefined();

  editorLoading.gate.resolve();

  for (const cell of cells) {
    const label = cell.language === 'bibtex' ? 'Notebook sources' : `Source of cell ${cell.name}`;
    await expect
      .poll(() => screen.container.querySelector(`.cm-content[aria-label="${label}"]`))
      .not.toBeNull();
    const content = screen.container.querySelector<HTMLElement>(`.cm-content[aria-label="${label}"]`)!;
    const from = cell.source.indexOf('target');
    const to = from + 'target'.length;
    const editor = EditorView.findFromDOM(content)!;
    await expect.poll(() => editor.state.selection.main.from).toBe(from);
    expect(editor.state.selection.main.to).toBe(to);
    expect(editor.state.sliceDoc(from, to)).toBe('target');
  }
  await expect.element(emptyText).toHaveAttribute('contenteditable', 'true');
  expect(emptyHost.getBoundingClientRect().height).toBe(emptyHeight);
  await expect.element(screen.getByLabelText('Notebook sources')).toHaveFocus();
  registry.reveal('vim-pending', {from, to});
  await expect.element(screen.getByLabelText('Source of cell vim-pending')).toHaveFocus();
});

test("the editor takes its stand-in's place in one change, so no moment holds two controls of one name", async () => {
  onTestFinished(() => editorLoading.gate.resolve());
  const label = 'Source of cell swapped';
  const counts: number[] = [];
  const screen = await render(
    <Provider store={createEditorStore()}>
      <CellEditor
        cell={{name: 'swapped', language: 'ts', source: SOURCE}}
        readSource={() => SOURCE}
        problems={[]}
        checkedSource={undefined}
        links={IDLE_LINKS}
      />
    </Provider>
  );
  const host = screen.container;
  const observer = new MutationObserver(() => {
    counts.push(host.querySelectorAll(`[aria-label="${label}"]`).length);
  });
  observer.observe(host, {childList: true, subtree: true});
  onTestFinished(() => observer.disconnect());
  editorLoading.gate.resolve();

  await expect.element(screen.getByRole('textbox', {name: label})).toBeVisible();
  await expect.poll(() => counts.at(-1)).toBe(1);
  expect(counts.filter(count => count > 1)).toEqual([]);
});

test('a selection-only reveal preserves outside focus and page position', async () => {
  const source = Array.from({length: 200}, (_, index) => `export const value${index} = ${index};`).join('\n');
  const registry = createEditorRegistry();
  const screen = await render(
    <Provider store={createEditorStore()}>
      <button type="button">Stay here</button>
      <CellEditor
        cell={{name: 'quiet', language: 'ts', source}}
        readSource={() => source}
        problems={[]}
        checkedSource={undefined}
        links={{...IDLE_LINKS, onViewChange: view => registry.attach('quiet', view)}}
      />
    </Provider>
  );
  await expect.poll(() => registry.find('quiet')).toBeDefined();
  const content = screen.container.querySelector<HTMLElement>('.cm-content')!;
  const editor = EditorView.findFromDOM(content)!;
  const outside = screen.getByRole('button', {name: 'Stay here'});
  await userEvent.click(outside);
  const before = {page: window.scrollY, editor: editor.scrollDOM.scrollTop};
  const from = source.lastIndexOf('value199');
  const to = from + 'value199'.length;

  registry.find('quiet')!.reveal({from, to}, 'select');

  await expect.poll(() => editor.state.selection.main.from).toBe(from);
  expect(editor.state.selection.main.to).toBe(to);
  await expect.element(outside).toHaveFocus();
  expect({page: window.scrollY, editor: editor.scrollDOM.scrollTop}).toEqual(before);
});

test.each(['refresh', 'in-flight'] as const)(
  'a quiet reveal stays silent with real signature help (%s delivery)',
  async mode => {
    editorLoading.gate.resolve();
    const notebook = readNotebookFile(`---
typerion: 1
title: Quiet signature
summary: ''
---

\`\`\`ts {#signature}
function pair(first: number, second: number) { return first + second; }
pair(11, 22);
\`\`\`
`).notebook!;
    const cell = notebook.cells[0]!;
    const checker = createNotebookChecker({resolve: () => Promise.resolve({kind: 'missing'})});
    const language = createNotebookLanguage(checker, searchNoNodes);
    const registry = createEditorRegistry();
    language.attach({
      readNotebook: () => notebook,
      readPackageHover: () => undefined,
      openPackage: () => undefined,
      readCellName: id => id,
      editCell: (name, edits) => registry.find(name)?.applyEdits(edits),
      reveal: (name, span) => {
        registry.reveal(name, span);
      },
      readSharedNames: () => undefined,
      askR: () => Promise.resolve(undefined),
      prepareNodeNavigation: () => ({open: () => undefined, close: () => undefined})
    });
    const actual = language.forCell(cell.name);
    const delivery: {
      gate: Promise<void> | undefined;
      replies: readonly Promise<CellSignatureHelp | undefined>[];
    } = {gate: undefined, replies: []};
    const service = {
      ...actual,
      signatureHelp: (...args: Parameters<typeof actual.signatureHelp>) => {
        const gate = delivery.gate;
        const reply = actual.signatureHelp(...args).then(async help => {
          await gate;
          return help;
        });
        delivery.replies = [...delivery.replies, reply];
        return reply;
      }
    };
    const gate = createDeferred<void>();
    onTestFinished(() => {
      gate.resolve();
      checker.dispose();
    });
    const screen = await render(
      <Provider store={createEditorStore()}>
        <label>
          Outside signature
          <input aria-label="Outside signature" />
        </label>
        <CellEditor
          cell={cell}
          readSource={() => cell.source}
          problems={[]}
          checkedSource={undefined}
          links={{
            ...IDLE_LINKS,
            languageService: service,
            onViewChange: view => registry.attach(cell.name, view)
          }}
        />
      </Provider>
    );
    await expect.poll(() => registry.find(cell.name)).toBeDefined();
    const content = screen.container.querySelector<HTMLElement>('.cm-content')!;
    const editor = EditorView.findFromDOM(content)!;
    await userEvent.click(content);
    const first = cell.source.lastIndexOf('11');
    editor.dispatch({selection: {anchor: first + 1}});
    const modifiers = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
    await userEvent.keyboard(`{${modifiers}>}{Shift>}{Space}{/Shift}{/${modifiers}}`);
    await expect
      .poll(() => screen.container.querySelector('.cm-typerion-active-parameter')?.textContent)
      .toBe('first: number');
    await settleSignatureReplies(() => delivery.replies);
    const liveRegion = screen.container.querySelector<HTMLElement>('[role="status"]')!;
    const announcement = liveRegion.textContent;
    expect(announcement).toContain('first: number');
    delivery.gate = gate.promise;
    if (mode === 'in-flight') {
      const sent = delivery.replies.length;
      editor.dispatch({selection: {anchor: first + 2}});
      await expect.poll(() => delivery.replies.length).toBeGreaterThan(sent);
    }
    const outside = screen.getByRole('textbox', {name: 'Outside signature'});
    await userEvent.click(outside);
    const mutations = {count: 0};
    const observer = new MutationObserver(records => {
      mutations.count += records.length;
    });
    observer.observe(liveRegion, {childList: true, characterData: true, subtree: true});
    onTestFinished(() => observer.disconnect());
    const before = {page: window.scrollY, editor: editor.scrollDOM.scrollTop};
    const from = cell.source.lastIndexOf('22');
    const to = from + 2;

    registry.find(cell.name)!.reveal({from, to}, 'select');
    gate.resolve();
    await settleSignatureReplies(() => delivery.replies);

    expect(editor.state.selection.main.from).toBe(from);
    expect(editor.state.selection.main.to).toBe(to);
    await expect.element(outside).toHaveFocus();
    expect({page: window.scrollY, editor: editor.scrollDOM.scrollTop}).toEqual(before);
    expect(liveRegion.textContent).toBe(announcement);
    expect(mutations.count + observer.takeRecords().length).toBe(0);
  },
  LANGUAGE_TIMEOUT_MS
);

test.each(['editor-closed', 'row-removed'] as const)(
  'a late real definition cannot reclaim focus after its origin is %s',
  async retirement => {
    editorLoading.gate.resolve();
    const notebook = readNotebookFile(`---
typerion: 1
title: Late definition
summary: ''
---

\`\`\`ts {#calc}
export const count = 7;
\`\`\`

\`\`\`ts {#code}
import {count} from 'cell:calc';
export const copied = count;
\`\`\`
`).notebook;
    const origin = notebook?.cells.find(cell => cell.name === 'code');
    const target = notebook?.cells.find(cell => cell.name === 'calc');
    if (notebook === undefined || origin === undefined || target === undefined) {
      throw new Error('The real definition fixture must contain both TypeScript cells.');
    }
    const checker = createNotebookChecker({resolve: () => Promise.resolve({kind: 'missing'})});
    const ready = createDeferred<Awaited<ReturnType<typeof checker.definition>>>();
    const release = createDeferred<void>();
    const completed = createDeferred<void>();
    const language = createNotebookLanguage(
      {
        ...checker,
        definition: async (...args: Parameters<typeof checker.definition>) => {
          const outcome = await checker.definition(...args);
          ready.resolve(outcome);
          await release.promise;
          return outcome;
        }
      },
      searchNoNodes
    );
    const registry = createEditorRegistry();
    const layout = {hasOrigin: true};
    language.attach({
      readPackageHover: () => undefined,
      openPackage: () => undefined,
      readNotebook: () =>
        layout.hasOrigin ? notebook : {...notebook, cells: notebook.cells.filter(cell => cell !== origin)},
      readCellName: cellId => (cellId === origin.name && !layout.hasOrigin ? undefined : cellId),
      editCell: (name, edits) => registry.find(name)?.applyEdits(edits),
      reveal: (name, span) => registry.reveal(name, span),
      readSharedNames: () => undefined,
      askR: () => Promise.resolve(undefined),
      prepareNodeNavigation: () => ({open: () => undefined, close: () => undefined})
    });
    const actual = language.forCell(origin.name);
    const service = {
      ...actual,
      goToDefinition: async (...args: Parameters<typeof actual.goToDefinition>) => {
        try {
          return await actual.goToDefinition(...args);
        } finally {
          completed.resolve();
        }
      }
    };
    onTestFinished(() => {
      release.resolve();
      checker.dispose();
    });
    const draw = (originEditor: 'shown' | 'hidden') => (
      <Provider store={createEditorStore()}>
        <button type="button">Keep this focus</button>
        {originEditor === 'shown' && (
          <CellEditor
            key={origin.name}
            cell={origin}
            readSource={() => origin.source}
            problems={[]}
            checkedSource={undefined}
            links={{
              ...IDLE_LINKS,
              languageService: service,
              onViewChange: view => registry.attach(origin.name, view)
            }}
          />
        )}
        <CellEditor
          key={target.name}
          cell={target}
          readSource={() => target.source}
          problems={[]}
          checkedSource={undefined}
          links={{...IDLE_LINKS, onViewChange: view => registry.attach(target.name, view)}}
        />
      </Provider>
    );
    const screen = await render(draw('shown'));
    await expect.poll(() => registry.find(origin.name)).toBeDefined();
    await expect.poll(() => registry.find(target.name)).toBeDefined();
    const content = screen.getByRole('textbox', {name: 'Source of cell code'});
    await userEvent.click(content);
    const element = content.element();
    if (!(element instanceof HTMLElement)) {
      throw new Error('The originating editor must be an HTML text field.');
    }
    const editor = EditorView.findFromDOM(element);
    if (editor === null) {
      throw new Error('The originating CodeMirror editor must be mounted.');
    }
    editor.dispatch({selection: {anchor: origin.source.lastIndexOf('count') + 1}});
    await userEvent.keyboard('{F12}');
    const outcome = await ready.promise;
    if (outcome.kind !== 'answered') {
      throw new Error(`The real definition query was ${outcome.kind}.`);
    }
    expect(outcome.value.some(definition => 'cell' in definition && definition.cell === target.name)).toBe(
      true
    );
    if (retirement === 'editor-closed') {
      await screen.rerender(draw('hidden'));
      await expect.poll(() => registry.find(origin.name)).toBeUndefined();
    } else {
      layout.hasOrigin = false;
    }
    const outside = screen.getByRole('button', {name: 'Keep this focus'});
    await userEvent.click(outside);
    release.resolve();
    await completed.promise;
    expect(document.activeElement).toBe(outside.element());
  },
  LANGUAGE_TIMEOUT_MS
);

test('an older editor cursor frame cannot scroll away from newer editor navigation', async () => {
  editorLoading.gate.resolve();
  const registry = createEditorRegistry();
  const screen = await render(
    <Provider store={createEditorStore()}>
      <CellEditor
        cell={{name: 'above', language: 'ts', source: 'const above = 1;'}}
        readSource={() => 'const above = 1;'}
        problems={[]}
        checkedSource={undefined}
        links={{...IDLE_LINKS, onViewChange: view => registry.attach('above', view)}}
      />
      <div style={{height: '200vh'}} aria-hidden="true" />
      <CellEditor
        cell={{name: 'below', language: 'ts', source: 'const below = 2;'}}
        readSource={() => 'const below = 2;'}
        problems={[]}
        checkedSource={undefined}
        links={{...IDLE_LINKS, onViewChange: view => registry.attach('below', view)}}
      />
    </Provider>
  );
  await expect.poll(() => registry.find('above')).toBeDefined();
  await expect.poll(() => registry.find('below')).toBeDefined();
  const above = screen.getByRole('textbox', {name: 'Source of cell above'});
  const below = screen.getByRole('textbox', {name: 'Source of cell below'});
  await userEvent.click(above);
  const editor = EditorView.findFromDOM(above.element() as HTMLElement)!;
  editor.dispatch({selection: {anchor: 0}});
  const deliver = holdCursorScrollFrame(editor);

  registry.find('below')!.reveal({from: 6, to: 11}, 'focus');
  await expect.element(below).toHaveFocus();
  await expect.poll(() => below.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  await expect
    .poll(() => below.element().getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(window.innerHeight);
  expect(above.element().getBoundingClientRect().bottom).toBeLessThan(0);
  const before = window.scrollY;
  await deliver();

  await expect.element(below).toHaveFocus();
  expect(window.scrollY).toBe(before);
});

test('a quiet reveal retires an older cursor frame even while its editor keeps focus', async () => {
  editorLoading.gate.resolve();
  const source = Array.from({length: 200}, (_, index) => `export const value${index} = ${index};`).join('\n');
  const registry = createEditorRegistry();
  const screen = await render(
    <Provider store={createEditorStore()}>
      <CellEditor
        cell={{name: 'quiet-frame', language: 'ts', source}}
        readSource={() => source}
        problems={[]}
        checkedSource={undefined}
        links={{...IDLE_LINKS, onViewChange: view => registry.attach('quiet-frame', view)}}
      />
    </Provider>
  );
  await expect.poll(() => registry.find('quiet-frame')).toBeDefined();
  const content = screen.getByRole('textbox', {name: 'Source of cell quiet-frame'});
  await userEvent.click(content);
  const editor = EditorView.findFromDOM(content.element() as HTMLElement)!;
  registry.find('quiet-frame')!.reveal({from: 0, to: 0}, 'focus');
  const positioned = createDeferred<void>();
  requestAnimationFrame(() => positioned.resolve());
  await positioned.promise;
  expect(editor.coordsAtPos(0)!.top).toBeGreaterThanOrEqual(0);
  const target = Array.from({length: editor.state.doc.lines}, (_, index) =>
    editor.state.doc.line(index + 1)
  ).find(line => {
    const box = editor.coordsAtPos(line.from);
    return box !== null && box.top > window.innerHeight;
  });
  expect(target).toBeDefined();
  const deliver = holdCursorScrollFrame(editor);
  const from = target!.from;
  const to = target!.to;
  const before = {page: window.scrollY, editor: editor.scrollDOM.scrollTop};

  registry.find('quiet-frame')!.reveal({from, to}, 'select');
  await deliver();

  expect(editor.state.selection.main.from).toBe(from);
  expect(editor.state.selection.main.to).toBe(to);
  await expect.element(content).toHaveFocus();
  expect({page: window.scrollY, editor: editor.scrollDOM.scrollTop}).toEqual(before);
});

test('problems found in older text are left to the next check, not drawn at offsets that moved', async () => {
  const screen = await render(<Editor checkedSource={`// a line typed since\n${SOURCE}`} />);
  await vi.waitFor(() => expect(screen.container.querySelector('.cm-content')).not.toBeNull());
  expect(screen.container.querySelector('.cm-lintRange-error')).toBeNull();

  await screen.rerender(<Editor checkedSource={SOURCE} />);
  await vi.waitFor(() =>
    expect(screen.container.querySelector('.cm-lintRange-error')?.textContent).toBe('a')
  );
});

test('a long line typed on a phone shows its start again once the author moves on', async () => {
  await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
  const screen = await render(
    <>
      <Editor checkedSource={SOURCE} />
      <button type="button">Elsewhere</button>
    </>
  );
  const content = await vi.waitFor(() => {
    const found = screen.container.querySelector<HTMLElement>('.cm-content');
    if (found === null) {
      throw new Error('CodeMirror hasn’t replaced its stand-in yet.');
    }
    return found;
  });
  await userEvent.click(content);
  await userEvent.keyboard('{End} // a comment long enough to run past a phone’s width');
  const scroller = screen.container.querySelector<HTMLElement>('.cm-scroller')!;
  expect(scroller.scrollLeft).toBeGreaterThan(0);

  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));

  expect(scroller.scrollLeft).toBe(0);
});

test("a Python cell's source is colored as Python, and a block's next line indents four spaces", async () => {
  const {content, sources} = await pressEnterAtEnd('py', 'def f():');

  const keyword = [...content.querySelectorAll('span')].find(span => span.textContent === 'def');
  // Highlighting wraps each token in a span of its style's class. Plain text has none.
  expect(keyword?.className).toMatch(/\S/);
  expect(sources.at(-1)).toBe('def f():\n    ');
});

test("a TypeScript block's next line indents two spaces", async () => {
  const {sources} = await pressEnterAtEnd('ts', 'function f() {');

  expect(sources.at(-1)).toBe('function f() {\n  ');
});

test.each(['data', 'r', 'sql'] as const)('a %s cell accepts edits without a code grammar', async language => {
  const {content, sources} = await pressEnterAtEnd(language, 'plain source');
  expect(sources.at(-1)).toBe('plain source\n');
  expect(document.activeElement).toBe(content);
  expect(content.querySelectorAll('.cm-line span')).toHaveLength(0);
});

test('Markdown colors emphasis and continues list indentation without code line numbers', async () => {
  const {content, sources} = await pressEnterAtEnd('md', '- **A measured result**');
  expect(sources.at(-1)).toBe('- **A measured result**\n- ');
  const emphasis = [...content.querySelectorAll('span')].find(span =>
    span.textContent?.includes('A measured result')
  );
  expect(emphasis?.className).toMatch(/\S/);
  expect(content.closest('.cm-editor')?.querySelector('.cm-lineNumbers')).toBeNull();
  expect(content.classList.contains('cm-lineWrapping')).toBe(true);
});

test('BibTeX keeps nested and escaped multiline values colored through the next field', async () => {
  const source = [
    '@article{paper,',
    '  title = {A {nested}',
    '    title with \\} an escaped brace},',
    '  note = "A \\"quoted\\"',
    '    note",',
    '  year = 2026',
    '}'
  ].join('\n');
  const {content, sources} = await pressEnterAtEnd('bibtex', source);
  expect(sources.at(-1)).toBe(`${source}\n`);
  for (const token of ['@article', 'title', 'year', '2026']) {
    const span = [...content.querySelectorAll('span')].find(item => item.textContent === token);
    expect(span?.className, token).toMatch(/\S/);
  }
  expect(content.classList.contains('cm-lineWrapping')).toBe(true);
});

test('relabeling preserves the editor’s text, history and current diagnostic ranges', async () => {
  const current = {source: SOURCE};
  const onViewChange = vi.fn();
  const links: CellEditorLinks = {
    ...IDLE_LINKS,
    onSourceChange: source => {
      current.source = source;
    },
    onViewChange
  };
  const props = {
    cell: {name: 'sources', language: 'ts' as const, source: current.source},
    readSource: () => current.source,
    checkedSource: current.source,
    problems: [PROBLEM],
    links
  };
  const screen = await render(
    <Provider store={createEditorStore()}>
      <CellEditor {...props} />
    </Provider>
  );
  const content = await vi.waitFor(() => {
    const found = screen.container.querySelector<HTMLElement>('.cm-content');
    if (found === null) {
      throw new Error('CodeMirror has not replaced its stand-in yet.');
    }
    return found;
  });
  await vi.waitFor(() =>
    expect(screen.container.querySelector('.cm-lintRange-error')?.textContent).toBe('a')
  );
  await userEvent.click(content);
  await userEvent.keyboard('{ControlOrMeta>}{End}{/ControlOrMeta}x');
  await screen.rerender(
    <Provider store={createEditorStore()}>
      <CellEditor {...props} cell={{...props.cell, name: 'bibliography'}} />
    </Provider>
  );
  expect(screen.container.querySelector('.cm-content')).toBe(content);
  expect(content.getAttribute('aria-label')).toBe('Source of cell bibliography');
  expect(screen.container.querySelector('.cm-lintRange-error')?.textContent).toBe('a');
  await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
  expect(current.source).toBe(props.cell.source);
});

test.each(
  (['ts', 'py', 'r', 'lua', 'sql', 'md', 'data', 'bibtex', 'html', 'css'] as const).flatMap(language =>
    [1100, PHONE_WIDTH].map(width => ({language, width}))
  )
)(
  'a $language editor at $width px describes its exit without a footer or focus layout shift',
  async ({language, width}) => {
    await page.viewport(width, PHONE_HEIGHT);
    const screen = await render(
      <Provider store={createEditorStore()}>
        <EditorKeyboardHint />
        <CellEditor
          cell={{name: 'hinted', language, source: SOURCE}}
          readSource={() => SOURCE}
          problems={[]}
          checkedSource={undefined}
          links={IDLE_LINKS}
        />
        <button type="button">Next control</button>
      </Provider>
    );
    const editor = screen.getByRole('textbox');
    await expect.element(editor).toBeVisible();
    const host = editor.element().closest('[data-cell-editor]')!;
    const content = host.querySelector('.cm-editor')!;
    const next = screen.getByRole('button', {name: 'Next control'});
    const before = host.getBoundingClientRect().toJSON();
    const nextBefore = next.element().getBoundingClientRect().toJSON();
    expect(before.height).toBe(content.getBoundingClientRect().height);
    await userEvent.keyboard('{Tab}');
    await expect.element(editor).toHaveFocus();
    await expect.element(editor).toHaveAccessibleDescription(/Tab indents.*Escape, then Tab/);
    await expect
      .element(screen.getByText('Escape, then Tab leaves the editor.', {exact: true}))
      .toBeVisible();
    expect(host.getBoundingClientRect().toJSON()).toEqual(before);
    expect(next.element().getBoundingClientRect().toJSON()).toEqual(nextBefore);
    await userEvent.keyboard('{Escape}{Tab}');
    await expect.element(next).toHaveFocus();
    await expect
      .element(screen.getByText('Escape, then Tab leaves the editor.', {exact: true}))
      .not.toBeInTheDocument();
    expect(host.getBoundingClientRect().toJSON()).toEqual(before);
    expect(next.element().getBoundingClientRect().toJSON()).toEqual(nextBefore);
  }
);

/*
 * Components.
 */

function Editor({checkedSource}: {checkedSource: string}) {
  const [store] = useState(createEditorStore);
  return (
    <Provider store={store}>
      <CellEditor
        cell={{name: 'a', language: 'ts', source: SOURCE}}
        readSource={() => SOURCE}
        problems={[PROBLEM]}
        checkedSource={checkedSource}
        links={IDLE_LINKS}
      />
    </Provider>
  );
}

/*
 * Helpers.
 */

/** Drains actual checker replies and any signature refresh they schedule, without timing guesses. */
async function settleSignatureReplies(
  readReplies: () => readonly Promise<CellSignatureHelp | undefined>[]
): Promise<void> {
  const replies = readReplies();
  await Promise.all(replies);
  const frame = createDeferred<void>();
  requestAnimationFrame(() => frame.resolve());
  await frame.promise;
  if (readReplies().length !== replies.length) {
    await settleSignatureReplies(readReplies);
  }
}

/** Holds cursor work for native frame delivery after a newer action has taken ownership. */
function holdCursorScrollFrame(editor: EditorView): () => Promise<void> {
  const request = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const frames = new Map<number, FrameRequestCallback>();
  // Keep CodeMirror's own measurement queued normally before holding the cursor command's new work.
  editor.requestMeasure();
  const requestSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    const id = request(() => undefined);
    frames.set(id, callback);
    return id;
  });
  const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => {
    frames.delete(id);
    cancel(id);
  });
  onTestFinished(() => {
    requestSpy.mockRestore();
    cancelSpy.mockRestore();
    for (const id of frames.keys()) {
      cancel(id);
    }
    frames.clear();
  });
  expect(cursorCharRight(editor)).toBe(true);
  requestSpy.mockRestore();
  expect(frames.size).toBeGreaterThan(0);
  return () => {
    const frame = createDeferred<void>();
    request(time => {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) {
        callback(time);
      }
      frame.resolve();
    });
    return frame.promise;
  };
}

/**
 * An editor of `language` on `source`, with Enter pressed at its end, and every source it reported.
 * @sideEffect Renders the editor and types in it.
 */
async function pressEnterAtEnd(
  language: CellEditorLanguage,
  source: string
): Promise<{readonly content: HTMLElement; readonly sources: readonly string[]}> {
  const sources: {current: readonly string[]} = {current: []};
  const screen = await render(
    <Provider store={createEditorStore()}>
      <CellEditor
        cell={{name: 'a', language, source}}
        readSource={() => source}
        problems={[]}
        checkedSource={undefined}
        links={{
          ...IDLE_LINKS,
          onSourceChange: next => {
            sources.current = [...sources.current, next];
          }
        }}
      />
    </Provider>
  );
  const content = await vi.waitFor(() => {
    const found = screen.container.querySelector<HTMLElement>('.cm-content');
    if (found === null) {
      throw new Error('CodeMirror hasn’t replaced its stand-in yet.');
    }
    return found;
  });
  await userEvent.click(content);
  await userEvent.keyboard('{ControlOrMeta>}{End}{/ControlOrMeta}{Enter}');
  return {content, sources: sources.current};
}
