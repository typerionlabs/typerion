import {EditorView} from '@codemirror/view';
import type {CellSignatureHelp} from '@typerionlabs/compiler';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {CellEditor} from '#/CellEditor.tsx';
import type {CellEditorLinks} from '#/CellEditor.tsx';
import type {CellEditorLanguage} from '#/cellEditorView.ts';
import type * as EditorModule from '#/cellEditorView.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {createEditorRegistry} from '#/editorRegistry.ts';
import {createNotebookLanguage} from '#/notebookLanguage.ts';

const editorLoading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  return createDeferred<void>();
});

vi.mock('#/cellEditorView.ts', async original => {
  await editorLoading.promise;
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
  code: 'TS2322'
};

/*
 * Tests.
 */

test('a late code editor preserves a newer sources selection and focus', async () => {
  onTestFinished(() => editorLoading.resolve());
  const registry = createEditorRegistry();
  const cells = [
    {name: 'references', language: 'bibtex', source: '@article{target, title={A measured result}}'},
    {name: 'calculation', language: 'ts', source: 'const first = 1;\nexport const target = 2;'}
  ] as const;
  const screen = await render(
    <>
      {cells.map(cell => (
        <CellEditor
          key={cell.name}
          cellName={cell.name}
          language={cell.language}
          initialSource={cell.source}
          readSource={() => cell.source}
          problems={[]}
          checkedSource={cell.source}
          links={{...IDLE_LINKS, onViewChange: view => registry.attach(cell.name, view)}}
        />
      ))}
    </>
  );
  for (const cell of [cells[1], cells[0]]) {
    const label = cell.language === 'bibtex' ? 'Notebook sources' : `Source of cell ${cell.name}`;
    await userEvent.click(page.getByLabelText(label));
    const from = cell.source.indexOf('target');
    registry.reveal(cell.name, {from, to: from + 'target'.length});
  }
  editorLoading.resolve();
  await vi.waitFor(() => {
    for (const cell of cells) {
      const label = cell.language === 'bibtex' ? 'Notebook sources' : `Source of cell ${cell.name}`;
      const content = screen.container.querySelector<HTMLElement>(`.cm-content[aria-label="${label}"]`);
      const editor = content?.closest<HTMLElement>('.cm-editor');
      if (editor === null || editor === undefined) {
        throw new Error(`The editor for ${cell.name} has not loaded.`);
      }
      const view = EditorView.findFromDOM(editor);
      const from = cell.source.indexOf('target');
      expect(view?.state.selection.main.from).toBe(from);
      expect(view?.state.selection.main.to).toBe(from + 'target'.length);
    }
  });
  await expect.element(page.getByLabelText('Notebook sources')).toHaveFocus();
});

test.each(['refresh', 'in-flight'] as const)(
  'a quiet reveal stays silent with real signature help (%s delivery)',
  async mode => {
    editorLoading.resolve();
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
    const language = createNotebookLanguage(checker);
    const registry = createEditorRegistry();
    language.attach({
      readNotebook: () => notebook,
      readCellName: id => id,
      editCell: (name, edits) => registry.find(name)?.applyEdits(edits),
      reveal: (name, span) => {
        registry.reveal(name, span);
      },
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
      <>
        <label>
          Outside signature
          <input aria-label="Outside signature" />
        </label>
        <CellEditor
          cellName={cell.name}
          language="ts"
          initialSource={cell.source}
          readSource={() => cell.source}
          problems={[]}
          checkedSource={undefined}
          links={{
            ...IDLE_LINKS,
            languageService: service,
            onViewChange: view => registry.attach(cell.name, view)
          }}
        />
      </>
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
    editorLoading.resolve();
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
    const language = createNotebookLanguage({
      ...checker,
      definition: async (...args: Parameters<typeof checker.definition>) => {
        const outcome = await checker.definition(...args);
        ready.resolve(outcome);
        await release.promise;
        return outcome;
      }
    });
    const registry = createEditorRegistry();
    const layout = {hasOrigin: true};
    language.attach({
      readNotebook: () =>
        layout.hasOrigin ? notebook : {...notebook, cells: notebook.cells.filter(cell => cell !== origin)},
      readCellName: cellId => (cellId === origin.name && !layout.hasOrigin ? undefined : cellId),
      editCell: (name, edits) => registry.find(name)?.applyEdits(edits),
      reveal: (name, span) => registry.reveal(name, span),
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
      <>
        <button type="button">Keep this focus</button>
        {originEditor === 'shown' && (
          <CellEditor
            key={origin.name}
            cellName={origin.name}
            language="ts"
            initialSource={origin.source}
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
          cellName={target.name}
          language="ts"
          initialSource={target.source}
          readSource={() => target.source}
          problems={[]}
          checkedSource={undefined}
          links={{...IDLE_LINKS, onViewChange: view => registry.attach(target.name, view)}}
        />
      </>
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
    language: 'ts' as const,
    initialSource: current.source,
    readSource: () => current.source,
    checkedSource: current.source,
    problems: [PROBLEM],
    links
  };
  const screen = await render(<CellEditor {...props} cellName="sources" />);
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
  await screen.rerender(<CellEditor {...props} cellName="bibliography" />);
  expect(screen.container.querySelector('.cm-content')).toBe(content);
  expect(content.getAttribute('aria-label')).toBe('Source of cell bibliography');
  expect(screen.container.querySelector('.cm-lintRange-error')?.textContent).toBe('a');
  await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
  expect(current.source).toBe(props.initialSource);
});

/*
 * Components.
 */

function Editor({checkedSource}: {checkedSource: string}) {
  return (
    <CellEditor
      cellName="a"
      language="ts"
      initialSource={SOURCE}
      readSource={() => SOURCE}
      problems={[PROBLEM]}
      checkedSource={checkedSource}
      links={IDLE_LINKS}
    />
  );
}

/*
 * Helpers.
 */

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
    <CellEditor
      cellName="a"
      language={language}
      initialSource={source}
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

/** @sideEffect Waits for checker replies and the frames they schedule. */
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
