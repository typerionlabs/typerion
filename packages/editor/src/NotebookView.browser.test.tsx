import '#/index.css';
import {completionStatus} from '@codemirror/autocomplete';
import {EditorView} from '@codemirror/view';
import {QueryClient} from '@tanstack/react-query';
import type * as CompilerModule from '@typerionlabs/compiler/browser';
import type {NotebookChecker} from '@typerionlabs/compiler/browser';
import {computePublishedNotebookHash, readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {PublishedNotebookSnapshot} from '@typerionlabs/format';
import {emulateTouchScreen} from '@typerionlabs/ui/testing/pointer';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {SAVE_DELAY_MS} from '#/draftSaver.ts';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {NotebookView} from '#/NotebookView.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {expectViewFrameText, pressRunAll, renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {renderTextTemplate} from '#/textRendering.ts';
import type {EditorHost, NotebookStore} from '#/types/host.ts';

vi.mock('#/textRendering.ts', {spy: true});

/*
 * Types.
 */

type RenameAnswer = Awaited<ReturnType<NotebookChecker['rename']>>;

type HeldRename = {
  readonly release: Promise<void>;
  readonly onAnswer: (answer: RenameAnswer) => void;
  delivery: Promise<RenameAnswer> | undefined;
};

/*
 * Constants.
 */

const LOAD_TIMEOUT_MS = 30_000;
/** Pyodide and webR each load on a cell's first run, which takes far longer than a JavaScript cell. */
const NATIVE_LOAD_TIMEOUT_MS = 150_000;
const NATIVE_TEST_TIMEOUT_MS = 240_000;
const TEST_TIMEOUT_MS = 60_000;
const CITATION_FOCUS_TIMEOUT_MS = 2_000;
const METADATA_PUBLICATION_TIMEOUT_MS = 2_000;
const LANGUAGE_FOCUS_TIMEOUT_MS = 5_000;
const FAILED_VIEW_HEIGHT_PX = 600;
const CITATION_MISS_PX = 4;
const MODE_KEYS = '{ControlOrMeta>}e{/ControlOrMeta}';
const SHA256 = /^[0-9a-f]{64}$/;
const RUN_STAMP = /Ran at [\d.]+/;

/**
 * An R cell that installs glue from webR's build of CRAN, and stamps each run so a rerun can be told apart.
 */
const R_PINS_NOTEBOOK = `---
typerion: 1
title: 'R pins'
summary: ''
---

\`\`\`r {#greet}
library(glue)
cat(glue("Ran at {as.numeric(Sys.time())}"))
\`\`\`
`;

const SLIDER_SOURCE = [
  "import {slider} from 'typerion:input';",
  "export const amount = slider({label: 'Amount', min: 0, max: 10, step: 1, value: 5});",
  'export const seen = amount.get();'
].join('\n');

const CITED_SOURCE_KEY = 'orbit:2024/a';
const CITED_SOURCE_ENTRY = String.raw`@article{orbit:2024/a, title = "The {outer} orbit" # { --- } # {revisited}, author = {Milo Reed and {Survey {Group}}}, note = {Keep \{escaped\} braces}, year = 2024}`;
const SECOND_CITED_SOURCE_KEY = 'decoy';
const SECOND_CITED_SOURCE_ENTRY = '@misc{decoy, title = {Not the cited entry}, year = 2020}';
const CITATION_SOURCES = [
  '🌍 References follow.',
  SECOND_CITED_SOURCE_ENTRY,
  '',
  CITED_SOURCE_ENTRY,
  ''
].join('\r\n');
const ADJACENT_CITATION_CASES = [
  {name: 'Source 1', key: CITED_SOURCE_KEY, entry: CITED_SOURCE_ENTRY, side: 'above'},
  {name: 'Source 1', key: CITED_SOURCE_KEY, entry: CITED_SOURCE_ENTRY, side: 'below'},
  {name: 'Source 2', key: SECOND_CITED_SOURCE_KEY, entry: SECOND_CITED_SOURCE_ENTRY, side: 'above'},
  {name: 'Source 2', key: SECOND_CITED_SOURCE_KEY, entry: SECOND_CITED_SOURCE_ENTRY, side: 'below'}
] as const;

const renameDelivery = vi.hoisted(() => ({current: undefined as HeldRename | undefined}));

vi.mock('@typerionlabs/compiler/browser', async original => {
  const actual = await original<typeof CompilerModule>();
  return {
    ...actual,
    createNotebookChecker: (...options: Parameters<typeof actual.createNotebookChecker>) => {
      const checker = actual.createNotebookChecker(...options);
      return {
        ...checker,
        rename: (...args: Parameters<NotebookChecker['rename']>) => {
          const held = renameDelivery.current;
          const delivery = checker.rename(...args).then(async answer => {
            if (held !== undefined) {
              held.onAnswer(answer);
              await held.release;
            }
            return answer;
          });
          if (held !== undefined) {
            held.delivery = delivery;
          }
          return delivery;
        }
      };
    }
  };
});

/*
 * Tests.
 */

test(
  'a selected store scopes the runtime and both editor and reader view frames',
  async () => {
    const text = `---
typerion: 1
title: Selected store
summary: ''
---

\`\`\`ts {#drawing}
export const ready = true;
\`\`\`

\`\`\`html {for=drawing}
<p>Selected store frame</p>
\`\`\`
`;
    const defaultOrigin = `http://first-store.localhost:${SANDBOX_PORT}`;
    const selectedOrigin = `http://second-store.localhost:${SANDBOX_PORT}`;
    const base = createMemoryHost({sandboxOrigin: defaultOrigin, notebooks: {shared: text}});
    const selected = createMemoryHost({sandboxOrigin: selectedOrigin, notebooks: {shared: text}}).store;
    const origin = vi.fn((_notebookId: string, store?: NotebookStore) =>
      store === selected ? selectedOrigin : defaultOrigin
    );
    const host: EditorHost = {...base, sandboxOrigin: origin};
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="shared" store={selected} />
      </AppProvider>
    );
    const runtime = screen.getByTitle('Notebook runtime', {exact: true});
    await expect
      .poll(() => new URL((runtime.element() as HTMLIFrameElement).src).origin)
      .toBe(selectedOrigin);
    const view = screen.getByTitle('View of cell drawing', {exact: true});
    await expectViewFrameText(view, 'Selected store frame');
    expect(new URL((view.element() as HTMLIFrameElement).src).origin).toBe(selectedOrigin);
    await screen.getByRole('radio', {name: 'Preview', exact: true}).click();
    await expect
      .element(screen.getByRole('textbox', {name: 'Source of cell drawing'}))
      .not.toBeInTheDocument();
    await expectViewFrameText(view, 'Selected store frame');
    expect(new URL((view.element() as HTMLIFrameElement).src).origin).toBe(selectedOrigin);
    expect(origin).toHaveBeenCalledWith('shared', selected);
    expect(origin.mock.calls.every(([, store]) => store === selected)).toBe(true);
  },
  TEST_TIMEOUT_MS
);

test.each([
  {kind: 'prose', source: "import('cel"},
  {kind: 'inline code', source: "`import('cel`"},
  {kind: 'fenced code', source: "```text\nimport('cel\n```"},
  {kind: 'live expression', source: "Value ${import('cel"}
] as const)(
  'Markdown import suggestions respect $kind ownership',
  async ({kind, source}) => {
    await renderRunnablePage(`---
typerion: 1
title: Import ownership
summary: ''
---

\`\`\`ts {#calc}
export const period = 3;
\`\`\`

<!-- cell prose -->

${source}
`);
    await userEvent.click(page.getByRole('button', {name: 'Edit text of cell prose', exact: true}));
    const content = page.getByRole('textbox', {name: 'Source of cell prose'});
    const view = await vi.waitFor(() => readEditorView('prose'), {timeout: LOAD_TIMEOUT_MS});
    await userEvent.click(content);
    view.dispatch({
      selection: {anchor: source.indexOf("import('cel") + "import('cel".length}
    });
    await userEvent.keyboard('{Control>}{Space}{/Control}');
    await expect.poll(() => completionStatus(view.state)).not.toBe('pending');
    const option = page.getByRole('option', {name: /^cell:calc/});
    if (kind === 'live expression') {
      await expect.element(option, {timeout: LANGUAGE_FOCUS_TIMEOUT_MS}).toBeVisible();
    } else {
      await expect.element(option, {timeout: LANGUAGE_FOCUS_TIMEOUT_MS}).not.toBeInTheDocument();
    }
  },
  TEST_TIMEOUT_MS
);

test(
  'Markdown live expressions complete and navigate to their real TypeScript definitions',
  async () => {
    const targetSource = '/** Orbital period. */\nexport const period = 3;';
    const source = 'Period ${cell.calc.period}.';
    await renderRunnablePage(`---
typerion: 1
title: Markdown language
summary: ''
---

\`\`\`ts {#calc}
${targetSource}
\`\`\`

<!-- cell prose -->

${source}
`);
    await userEvent.click(page.getByRole('button', {name: 'Edit text of cell prose', exact: true}));
    const origin = page.getByRole('textbox', {name: 'Source of cell prose'});
    const target = page.getByRole('textbox', {name: 'Source of cell calc'});
    const originView = await vi.waitFor(() => readEditorView('prose'), {timeout: LOAD_TIMEOUT_MS});
    await vi.waitFor(() => readEditorView('calc'), {timeout: LOAD_TIMEOUT_MS});
    await userEvent.click(origin);
    originView.dispatch({selection: {anchor: source.indexOf('period') + 1}});
    await userEvent.keyboard('{F12}');
    await expect.element(target, {timeout: LANGUAGE_FOCUS_TIMEOUT_MS}).toHaveFocus();
    await expect.poll(() => readSelectedText('calc')).toBe('period');

    const draft = 'Period ${cell.calc.per}.';
    await userEvent.click(origin);
    originView.dispatch({
      changes: {from: 0, to: originView.state.doc.length, insert: draft},
      selection: {anchor: draft.indexOf('.per') + '.per'.length}
    });
    await userEvent.keyboard('{Control>}{Space}{/Control}');
    const completion = page.getByRole('option', {name: /period/});
    await expect.element(completion).toBeVisible();
    await expect
      .poll(() => document.querySelector('.cm-completionInfo')?.textContent)
      .toContain('Orbital period.');
    await userEvent.click(completion);
    await expect.poll(() => originView.state.doc.toString()).toBe(source);
    originView.dispatch({selection: {anchor: source.indexOf('period') + 1}});
    await userEvent.keyboard('{F12}');
    await expect.element(target, {timeout: LANGUAGE_FOCUS_TIMEOUT_MS}).toHaveFocus();
    await expect.poll(() => readSelectedText('calc')).toBe('period');
  },
  TEST_TIMEOUT_MS
);

test(
  'Markdown native import keyword keeps the authored expression brace',
  async () => {
    const source = 'Value ${imp}';
    await renderRunnablePage(`---
typerion: 1
title: Import keyword
summary: ''
---

<!-- cell prose -->

${source}
`);
    await userEvent.click(page.getByRole('button', {name: 'Edit text of cell prose', exact: true}));
    const content = page.getByRole('textbox', {name: 'Source of cell prose'});
    const view = await vi.waitFor(() => readEditorView('prose'), {timeout: LOAD_TIMEOUT_MS});
    await userEvent.click(content);
    view.dispatch({
      changes: {from: 0, to: view.state.doc.length, insert: source},
      selection: {anchor: source.indexOf('imp') + 'imp'.length}
    });
    await userEvent.keyboard('{Control>}{Space}{/Control}');
    const keyword = page.getByRole('option', {name: /^import(?:\s|$)/});
    await expect.element(keyword, {timeout: LANGUAGE_FOCUS_TIMEOUT_MS}).toBeVisible();
    await userEvent.click(keyword);
    await expect.poll(() => view.state.doc.toString()).toBe('Value ${import}');
  },
  TEST_TIMEOUT_MS
);

test(
  'failed prose retires hidden note ownership while last-good output and recovery stay current',
  async () => {
    const parsed = readNotebookFile(`---
typerion: 1
title: Rendering failure
summary: ''
---

<!-- cell first -->

First [^n].

[^n]: First definition.

<!-- cell second -->

Second [^n].

[^n]: Second definition.
`);
    if (parsed.notebook === undefined || parsed.notebook.cells.length !== 2) {
      throw new Error('The rendering failure fixture must contain both Markdown cells.');
    }
    const screen = await renderRunnablePage(writeNotebookFile(parsed.notebook));
    await expect.element(screen.getByText('First definition.')).toBeVisible();
    await expect.element(screen.getByText('Second definition.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell first'}));
    const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
    await expect.element(editor).toBeVisible();
    await vi.waitFor(() =>
      expect(screen.container.querySelector('.cm-content[aria-label="Source of cell first"]')).not.toBeNull()
    );
    await expect.element(screen.getByText('First definition.')).toBeVisible();
    const original = await vi.importActual<{renderTextTemplate: typeof renderTextTemplate}>(
      '#/textRendering.ts'
    );
    const failedSource = 'Changed $z$ without a note.';
    const recoveredSource = 'Recovered [^n].\n\n[^n]: Recovered definition.';
    const pending = createDeferred<void>();
    const started = createDeferred<void>();
    const pendingRecovery = createDeferred<void>();
    const recoveryStarted = createDeferred<void>();
    onTestFinished(() => {
      vi.mocked(renderTextTemplate).mockImplementation(original.renderTextTemplate);
      pending.resolve();
      pendingRecovery.resolve();
    });
    vi.mocked(renderTextTemplate).mockImplementation(async (...args) => {
      if (args[0] === failedSource) {
        started.resolve();
        await pending.promise;
        throw new Error('The requested formula chunk failed to load.');
      }
      if (args[0] === recoveredSource) {
        recoveryStarted.resolve();
        await pendingRecovery.promise;
      }
      return original.renderTextTemplate(...args);
    });
    await userEvent.fill(editor, failedSource);
    await started.promise;
    await expect.element(screen.getByText('First definition.')).toBeVisible();
    pending.resolve();
    await expect
      .element(screen.getByText('This text can’t be rendered. Its Markdown source is shown below.'))
      .toBeVisible();
    await expect.element(screen.getByText('First definition.')).not.toBeInTheDocument();
    await expect
      .element(screen.getByText('Second definition.'), {timeout: METADATA_PUBLICATION_TIMEOUT_MS})
      .toBeVisible();
    const note = screen.getByRole('link', {name: 'Note 1', exact: true}).element();
    const targetId = decodeURIComponent(note.getAttribute('href')?.slice(1) ?? '');
    expect(document.getElementById(targetId)?.textContent).toContain('Second definition.');
    await userEvent.fill(editor, recoveredSource);
    await recoveryStarted.promise;
    const first = screen.getByRole('article', {name: 'Cell first', exact: true});
    await expect
      .poll(() => first.element().querySelector('[data-text-prose] pre')?.textContent, {
        timeout: METADATA_PUBLICATION_TIMEOUT_MS
      })
      .toBe(recoveredSource);
    await expect.element(screen.getByText('Second definition.')).toBeVisible();
    pendingRecovery.resolve();
    await expect.element(screen.getByText('Recovered definition.')).toBeVisible();
    await expect.element(screen.getByText('Second definition.')).not.toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

test(
  'keyboard citation activation focuses and selects its exact authored source entry and announces its key',
  async () => {
    const parsed = readNotebookFile(`---
typerion: 1
title: 'Author citation navigation'
summary: ''
---

See [@${CITED_SOURCE_KEY}].

\`\`\`ts {#ready}
export const ready = true;
\`\`\`
`);
    if (parsed.notebook === undefined) {
      throw new Error('The citation navigation fixture must be a valid notebook.');
    }
    const notebook = {...parsed.notebook, references: CITATION_SOURCES};
    const onEdit = vi.fn();
    const host = createMemoryHost({sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`});
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <EditorProvider>
          <NotebookView
            notebookId="author-citation"
            notebookStore={host.store}
            readOpeningVersion={() => '1'}
            notebook={notebook}
            notices={null}
            onEdit={onEdit}
            renderFrame={frame => <PageFrame {...frame} />}
          />
        </EditorProvider>
      </AppProvider>
    );
    const sources = screen.getByRole('region', {name: 'Sources', exact: true});
    await expect.element(sources).toBeVisible();
    const editor = sources.getByRole('textbox', {name: 'Notebook sources', exact: true});
    await expect.element(editor).toBeVisible();
    await expect.element(editor).toHaveAttribute('contenteditable', 'true');
    const citation = screen.getByRole('link', {name: 'Source 1', exact: true});
    await expect.element(citation).toBeVisible();
    const citationLink = citation.element() as HTMLAnchorElement;
    citationLink.focus();
    await expect.element(citation).toHaveFocus();
    const originalUrl = location.href;
    const originalHistory = history.length;

    await userEvent.keyboard('{Enter}');

    await expect.element(editor, {timeout: CITATION_FOCUS_TIMEOUT_MS}).toHaveFocus();
    await expect.poll(() => window.getSelection()?.toString()).toBe(CITED_SOURCE_ENTRY);
    await expect.element(sources.getByRole('status').filter({hasText: CITED_SOURCE_KEY})).toBeInTheDocument();
    expect(location.href).toBe(originalUrl);
    expect(history.length).toBe(originalHistory);
    expect(onEdit).not.toHaveBeenCalled();
  },
  TEST_TIMEOUT_MS
);

test.each(ADJACENT_CITATION_CASES)(
  'inline citation touch just $side $name selects its own source beside the other citation without reflow during activation',
  async ({name, key, entry, side}) => {
    const {sources, editor, sourceView, proseCell, paragraph, citations, onEdit} =
      await renderAdjacentCitations();
    const originalSource = sourceView.state.doc.toString();
    const originalUrl = location.href;
    const originalHistory = history.length;

    await emulateTouchScreen();
    await expect.poll(() => matchMedia('(pointer: coarse)').matches).toBe(true);
    paragraph.scrollIntoView({block: 'center'});
    const originalLayout = readCitationLayout(paragraph, citations);
    const citation = proseCell.getByRole('link', {name, exact: true});
    const point = computeCitationMiss(citation.element(), paragraph, side);

    await tapInlinePoint(point);

    await expect.element(editor, {timeout: CITATION_FOCUS_TIMEOUT_MS}).toHaveFocus();
    await expect.poll(() => window.getSelection()?.toString()).toBe(entry);
    expect(
      sourceView.state.sliceDoc(sourceView.state.selection.main.from, sourceView.state.selection.main.to)
    ).toBe(entry);
    await expect.element(sources.getByRole('status').filter({hasText: key})).toBeInTheDocument();
    await expect.element(proseCell.getByRole('button', {name: /^Edit text of cell /})).toBeVisible();
    expect(proseCell.element().querySelector('[role="textbox"]')).toBeNull();
    expect(readCitationLayout(paragraph, citations)).toEqual(originalLayout);
    expect(sourceView.state.doc.toString()).toBe(originalSource);
    expect(location.href).toBe(originalUrl);
    expect(history.length).toBe(originalHistory);
    expect(onEdit).not.toHaveBeenCalled();
  },
  TEST_TIMEOUT_MS
);

test.each(['fine mouse', 'coarse mouse', 'modified coarse mouse'] as const)(
  'inline citation near misses from a %s keep the normal prose-edit action instead of navigating sources',
  async pointer => {
    const {editor, sourceView, proseCell, paragraph, citations, onEdit} = await renderAdjacentCitations();
    const originalSource = sourceView.state.doc.toString();
    const originalUrl = location.href;
    const originalHistory = history.length;
    if (pointer !== 'fine mouse') {
      await emulateTouchScreen();
    }
    expect(matchMedia('(pointer: coarse)').matches).toBe(pointer !== 'fine mouse');
    paragraph.scrollIntoView({block: 'center'});
    const point = computeCitationMiss(citations[0]!, paragraph, 'below');
    const target = document.elementFromPoint(point.x, point.y);
    if (!(target instanceof HTMLElement) || !proseCell.element().contains(target)) {
      throw new Error('The mouse near miss must land on the real prose cell.');
    }
    const box = target.getBoundingClientRect();

    await userEvent.click(target, {
      position: {x: point.x - box.left, y: point.y - box.top},
      modifiers: pointer === 'modified coarse mouse' ? ['Shift'] : []
    });

    await expect
      .element(proseCell.getByRole('button', {name: /^Finish editing text of cell /}))
      .toBeVisible();
    await expect.element(editor).not.toHaveFocus();
    expect(sourceView.state.selection.main.empty).toBe(true);
    expect(sourceView.state.doc.toString()).toBe(originalSource);
    expect(location.href).toBe(originalUrl);
    expect(history.length).toBe(originalHistory);
    expect(onEdit).not.toHaveBeenCalled();
  },
  TEST_TIMEOUT_MS
);

test(
  'deleting a neighboring code cell opens and focuses the surviving article-mode Markdown source',
  async () => {
    const parsed = readNotebookFile(`---
typerion: 1
title: 'Deferred Markdown focus'
summary: ''
---

\`\`\`ts {#discard}
export const discard = true;
\`\`\`

## Surviving text

Keep **this authored Markdown** unchanged.
`);
    const survivor = parsed.notebook?.cells.find(cell => cell.language === 'md');
    if (parsed.notebook === undefined || survivor === undefined) {
      throw new Error('The deferred focus fixture must contain a valid nonempty Markdown cell.');
    }
    const notebook = parsed.notebook;
    const onEdit = vi.fn<(readNotebook: () => typeof notebook) => void>();
    const host = createMemoryHost({sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`});
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <EditorProvider>
          <NotebookView
            notebookId="deferred-markdown-focus"
            notebookStore={host.store}
            readOpeningVersion={() => '1'}
            notebook={notebook}
            notices={null}
            onEdit={onEdit}
            renderFrame={frame => <PageFrame {...frame} />}
          />
        </EditorProvider>
      </AppProvider>
    );
    const proseCell = screen.getByRole('article', {name: `Cell ${survivor.name}`, exact: true});
    await expect.element(proseCell.getByRole('heading', {name: 'Surviving text', exact: true})).toBeVisible();
    await expect
      .element(proseCell.getByRole('button', {name: `Edit text of cell ${survivor.name}`, exact: true}))
      .toBeVisible();
    const survivorElement = proseCell.element();
    const editor = proseCell.getByRole('textbox', {name: `Source of cell ${survivor.name}`, exact: true});
    await expect.element(editor).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole('textbox', {name: 'Source of cell discard', exact: true}))
      .toHaveAttribute('contenteditable', 'true');

    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell discard', exact: true}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Delete', exact: true}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Press again to delete', exact: true}));

    await expect
      .element(screen.getByRole('article', {name: 'Cell discard', exact: true}))
      .not.toBeInTheDocument();
    await expect.poll(() => onEdit.mock.lastCall?.[0]().cells).toEqual([survivor]);
    expect(proseCell.element()).toBe(survivorElement);
    await expect.element(editor, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await expect.element(editor).toHaveAttribute('contenteditable', 'true');
    await expect.element(editor).toHaveFocus();
    const content = editor.element();
    if (!(content instanceof HTMLElement)) {
      throw new Error('The surviving Markdown source must mount an HTML editor element.');
    }
    const sourceView = EditorView.findFromDOM(content);
    if (sourceView === null) {
      throw new Error('The surviving Markdown source must mount its real CodeMirror view.');
    }
    expect(sourceView.hasFocus).toBe(true);
    expect(sourceView.state.doc.toString()).toBe(survivor.source);
    await expect
      .element(
        proseCell.getByRole('button', {name: `Finish editing text of cell ${survivor.name}`, exact: true})
      )
      .toBeVisible();
    expect(onEdit.mock.lastCall?.[0]().cells).toEqual([survivor]);
  },
  TEST_TIMEOUT_MS
);

test(
  'review.rename.retired: a real late rename cannot replace another notebook’s same-name data cell',
  async () => {
    const original = 'export const value = 1;';
    const source = 'name,count,kind\nmilo,3,first\nVega,4,second';
    const current = `---\ntyperion: 1\ntitle: Current data\nsummary: ''\n---\n\n\`\`\`csv {#shared key=name set=kind types=count:number .wide custom=kept}\n${source}\n\`\`\`\n`;
    const expected = readNotebookFile(current).notebook?.cells[0];
    if (expected?.language !== 'data') {
      throw new Error('The current notebook fixture must contain its data cell.');
    }
    const answered = createDeferred<RenameAnswer>();
    const release = createDeferred<void>();
    const held: HeldRename = {
      release: release.promise,
      onAnswer: answered.resolve,
      delivery: undefined
    };
    renameDelivery.current = held;
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {retired: notebookWithCell('shared', original), current}
    });
    const queryClient = new QueryClient();
    onTestFinished(() => {
      release.resolve();
      renameDelivery.current = undefined;
      queryClient.clear();
    });
    const screen = await render(
      <AppProvider host={host} queryClient={queryClient}>
        <DraftPage id="retired" />
      </AppProvider>
    );
    const content = screen.getByRole('textbox', {name: 'Source of cell shared'});
    await expect.element(content, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    const editor = EditorView.findFromDOM(content.element() as HTMLElement);
    if (editor === null) {
      throw new Error('The rename must start in the real mounted editor.');
    }
    editor.focus();
    editor.dispatch({selection: {anchor: original.indexOf('value')}});
    await userEvent.keyboard('{F2}');
    await userEvent.fill(screen.getByRole('textbox', {name: 'Rename value to'}), 'amount');
    await userEvent.keyboard('{Enter}');
    expect(await answered.promise).toMatchObject({
      kind: 'answered',
      value: {
        kind: 'renamed',
        changes: [{cell: 'shared', source: original, edits: [{insert: 'amount'}]}]
      }
    });

    await screen.rerender(
      <AppProvider host={host} queryClient={queryClient}>
        <DraftPage id="current" />
      </AppProvider>
    );
    const grid = screen.getByRole('grid', {name: 'Data of cell shared'});
    await expect.element(grid, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await expect.element(grid.getByRole('gridcell', {name: 'milo', exact: true})).toBeVisible();
    if (held.delivery === undefined) {
      throw new Error('The native rename answer must be held before the notebook changes.');
    }
    release.resolve();
    await held.delivery;
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    await expect.element(grid.getByRole('gridcell', {name: 'milo', exact: true})).toBeVisible();
    const count = grid.element().querySelector<HTMLElement>('[data-row="0"][data-column="1"]');
    if (count === null) {
      throw new Error('The current data cell must retain its count field.');
    }
    await userEvent.dblClick(count);
    await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '9');
    await userEvent.keyboard('{Enter}');
    await expect
      .poll(
        async () => {
          const saved = await host.store.open('current');
          return saved === undefined ? undefined : readNotebookFile(saved.text).notebook?.cells[0];
        },
        {timeout: LOAD_TIMEOUT_MS}
      )
      .toEqual({...expected, source: source.replace('milo,3', 'milo,9')});
  },
  TEST_TIMEOUT_MS
);

test(
  'Preview preserves live controls and unrelated module identity through Edit → Preview → Edit',
  async () => {
    const bodyMessage = crypto.randomUUID();
    const evaluations = new Map<number, string>();
    const receive = (event: MessageEvent<unknown>): void => {
      if (
        event.origin === `http://runnable.localhost:${SANDBOX_PORT}` &&
        typeof event.data === 'object' &&
        event.data !== null &&
        'type' in event.data &&
        event.data.type === bodyMessage &&
        'identity' in event.data &&
        typeof event.data.identity === 'string'
      ) {
        evaluations.set(evaluations.size, event.data.identity);
      }
    };
    window.addEventListener('message', receive);
    onTestFinished(() => window.removeEventListener('message', receive));
    await renderRunnablePage(`---
typerion: 1
title: Live preview
summary: ''
---

\`\`\`ts {#controls}
${SLIDER_SOURCE}
\`\`\`

\`\`\`ts {#unrelated}
export const identity = crypto.randomUUID();
window.parent.postMessage({type: ${JSON.stringify(bodyMessage)}, identity}, ${JSON.stringify(window.location.origin)});
\`\`\`
`);
    await waitForExport('controls', 'seen', '5');
    await expect.poll(() => evaluations.size, {timeout: LOAD_TIMEOUT_MS}).toBe(1);
    const identity = evaluations.get(0);
    if (identity === undefined) {
      throw new Error('The unrelated module must publish its real evaluation identity.');
    }
    await waitForExport('unrelated', 'identity', JSON.stringify(identity));
    const runtimeFrame = page.getByTitle('Notebook runtime').element();
    await nudgeAmount(2);
    await waitForExport('controls', 'seen', '7');

    const mode = page.getByRole('radiogroup', {name: 'Mode', exact: true});
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}));
    await expect
      .element(page.getByRole('textbox', {name: 'Source of cell controls'}))
      .not.toBeInTheDocument();
    // A reader sees a cell's controls in place of its exports, so the slider carries its live value.
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
    expect(page.getByLabelText('Values of cell controls', {exact: true}).query()).toBeNull();
    await expect
      .element(
        page
          .getByLabelText('Values of cell unrelated', {exact: true})
          .getByText(JSON.stringify(identity), {exact: true})
      )
      .toBeVisible();
    expect(page.getByTitle('Notebook runtime').element()).toBe(runtimeFrame);
    expect(evaluations.size).toBe(1);

    await nudgeAmount(1);
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('8');
    await userEvent.click(mode.getByRole('radio', {name: 'Edit', exact: true}));
    await waitForExport('controls', 'seen', '8');
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('8');
    await nudgeAmount(-1);
    await waitForExport('controls', 'seen', '7');
    await waitForExport('unrelated', 'identity', JSON.stringify(identity));
    expect(page.getByTitle('Notebook runtime').element()).toBe(runtimeFrame);
    expect(evaluations.size).toBe(1);
  },
  TEST_TIMEOUT_MS
);

test(
  'Preview flushes a pending text control before its mode shortcut returns to Edit',
  async () => {
    const screen = await renderRunnablePage(
      notebookWithCell(
        'words',
        [
          "import {text} from 'typerion:input';",
          "export const note = text({label: 'Note', value: 'saved'});",
          'export const echoed = note.get();'
        ].join('\n')
      )
    );
    await waitForExport('words', 'echoed', JSON.stringify('saved'));
    const mode = screen.getByRole('radiogroup', {name: 'Mode', exact: true});
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}));
    const field = screen.getByRole('textbox', {name: 'Note', exact: true});
    await expect.element(field).toHaveValue('saved');
    await userEvent.click(field);
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    try {
      await userEvent.keyboard('{End}!');
      await userEvent.keyboard(MODE_KEYS);
    } finally {
      vi.useRealTimers();
    }
    await expect.element(mode.getByRole('radio', {name: 'Edit', exact: true})).toBeChecked();
    await waitForExport('words', 'echoed', JSON.stringify('saved!'));
    await expect.element(screen.getByRole('textbox', {name: 'Note', exact: true})).toHaveValue('saved!');
  },
  TEST_TIMEOUT_MS
);

test(
  'Code and Output choices save an explicit empty presentation without losing the live result',
  async () => {
    const text = notebookWithCell('controls', SLIDER_SOURCE);
    const notebook = readNotebookFile(text).notebook;
    if (notebook === undefined) {
      throw new Error('The presentation fixture must contain a valid notebook.');
    }
    expect(notebook.cells[0]?.read).toBeUndefined();
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {presentation: text}
    });
    const queryClient = new QueryClient();
    onTestFinished(() => queryClient.clear());
    const screen = await render(
      <AppProvider host={host} queryClient={queryClient}>
        <DraftPage id="presentation" />
      </AppProvider>
    );
    const readSavedCells = async () => {
      const saved = await host.store.open('presentation');
      return saved === undefined ? undefined : readNotebookFile(saved.text).notebook?.cells;
    };
    await waitForExport('controls', 'seen', '5');
    await nudgeAmount(2);
    await waitForExport('controls', 'seen', '7');
    await expect.poll(readSavedCells, {timeout: LOAD_TIMEOUT_MS}).toEqual(notebook.cells);

    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell controls'}));
    await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'Output', exact: true}));
    await userEvent.keyboard('{Escape}');
    await expect
      .poll(readSavedCells, {timeout: LOAD_TIMEOUT_MS})
      .toEqual(notebook.cells.map(cell => ({...cell, read: []})));
    const mode = screen.getByRole('radiogroup', {name: 'Mode', exact: true});
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}));
    await expect
      .element(screen.getByRole('textbox', {name: 'Source of cell controls'}))
      .not.toBeInTheDocument();
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).not.toBeInTheDocument();
    await expect
      .element(screen.getByLabelText('Values of cell controls', {exact: true}))
      .not.toBeInTheDocument();

    await userEvent.click(mode.getByRole('radio', {name: 'Edit', exact: true}));
    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell controls'}));
    await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'Code', exact: true}));
    await userEvent.keyboard('{Escape}');
    await expect
      .poll(readSavedCells, {timeout: LOAD_TIMEOUT_MS})
      .toEqual(notebook.cells.map(cell => ({...cell, read: ['code']})));
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}));
    const code = screen.getByRole('group', {name: 'TypeScript source', exact: true});
    await expect.element(code).toBeVisible();
    expect(code.element().textContent).toBe(SLIDER_SOURCE);
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).not.toBeInTheDocument();

    await userEvent.click(mode.getByRole('radio', {name: 'Edit', exact: true}));
    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell controls'}));
    await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'Output', exact: true}));
    await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'Code', exact: true}));
    await userEvent.keyboard('{Escape}');
    await expect.poll(readSavedCells, {timeout: LOAD_TIMEOUT_MS}).toEqual(notebook.cells);
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}));
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
  },
  TEST_TIMEOUT_MS
);

test(
  'a renamed incarnation runs the latest reader value once, including moves after rename and a refused run',
  async () => {
    await renderRunnablePage(notebookWithCell('cell-1', SLIDER_SOURCE));
    await waitForExport('cell-1', 'seen', '5');
    await nudgeAmount(2);
    await waitForExport('cell-1', 'seen', '7');

    await renameCell('cell-1', 'middle');
    expect(readExport('middle', 'seen')).toBe('7');
    await renameCell('middle', 'renamed');
    expect(readExport('renamed', 'seen')).toBe('7');
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
    await nudgeAmount(1);
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('8');

    await replaceSource('renamed', "export const broken: number = 'not a number';");
    await pressRunAll();
    await expect.element(page.getByText('The notebook has type errors. Fix them to run it.')).toBeVisible();
    expect(readExport('renamed', 'seen')).toBe('7');
    await replaceSource('renamed', SLIDER_SOURCE);
    await pressRunAll();

    await waitForExport('renamed', 'seen', '8');
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('8');
    await nudgeAmount(1);
    await waitForExport('renamed', 'seen', '9');
    await pressRunAll();
    await waitForExport('renamed', 'seen', '9');
    await nudgeAmount(-1);
    await waitForExport('renamed', 'seen', '8');
  },
  TEST_TIMEOUT_MS
);

test(
  'a renamed cell retains recovery while a failed runtime dependency makes it skip',
  async () => {
    await renderRunnablePage(`---
typerion: 1
title: 'Skipped incarnation'
summary: ''
---

\`\`\`ts {#dep}
export const offset = 0;
\`\`\`

\`\`\`ts {#controls}
import {offset} from 'cell:dep';
${SLIDER_SOURCE.replace('value: 5', 'value: 5 + offset')}
\`\`\`
`);
    await waitForExport('controls', 'seen', '5');
    await nudgeAmount(2);
    await waitForExport('controls', 'seen', '7');
    await renameCell('controls', 'renamed');
    await replaceSource('dep', "throw new Error('Dependency failed at runtime.');\nexport const offset = 0;");
    await pressRunAll();
    await expect
      .element(
        page
          .getByRole('article', {name: 'Cell renamed'})
          .getByText('Skipped because cell dep did not finish.')
      )
      .toBeVisible();

    await replaceSource('dep', 'export const offset = 0;');
    await pressRunAll();
    await waitForExport('renamed', 'seen', '7');
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
    await nudgeAmount(1);
    await waitForExport('renamed', 'seen', '8');
  },
  TEST_TIMEOUT_MS
);

test(
  'deleting a renamed incarnation cannot seed a later cell that reuses its name',
  async () => {
    await renderRunnablePage(notebookWithCell('cell-1', SLIDER_SOURCE));
    await waitForExport('cell-1', 'seen', '5');
    await nudgeAmount(2);
    await waitForExport('cell-1', 'seen', '7');
    await renameCell('cell-1', 'renamed');
    await nudgeAmount(1);
    await userEvent.click(page.getByRole('button', {name: 'Actions for cell renamed'}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Delete', exact: true}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Press again to delete'}));
    await expect.element(page.getByRole('article', {name: 'Cell renamed'})).not.toBeInTheDocument();
    await userEvent.click(page.getByRole('button', {name: 'Add a TypeScript cell'}));
    const added = page.getByRole('article', {name: /^Cell cell-/});
    await expect.element(added).toBeVisible();
    const name = added.element().getAttribute('aria-label')!.slice('Cell '.length);
    await replaceSource(name, SLIDER_SOURCE.replace('value: 5', 'value: 3'));
    await renameCell(name, 'renamed');
    await pressRunAll();
    await waitForExport('renamed', 'seen', '3');
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('3');
    await nudgeAmount(1);
    await waitForExport('renamed', 'seen', '4');
  },
  TEST_TIMEOUT_MS
);

test(
  'a visible renamed clock continues ticking after its replacement incarnation runs',
  async () => {
    await renderRunnablePage(
      notebookWithCell(
        'clock',
        [
          "import {play} from 'typerion:input';",
          "export const clock = play({label: 'Clock'});",
          'export const seconds = Math.floor(clock.get());'
        ].join('\n')
      )
    );
    await waitForExport('clock', 'seconds', '0');
    await userEvent.click(page.getByRole('button', {name: 'Play Clock'}));
    await expect
      .poll(() => Number(readExport('clock', 'seconds')), {timeout: LOAD_TIMEOUT_MS})
      .toBeGreaterThanOrEqual(1);
    await renameCell('clock', 'renamed');
    const checkpoint = Number(readExport('renamed', 'seconds'));
    await expect.element(page.getByRole('button', {name: 'Pause Clock'})).toBeVisible();
    await pressRunAll();
    await expect
      .poll(() => Number(readExport('renamed', 'seconds')), {timeout: LOAD_TIMEOUT_MS})
      .toBeGreaterThan(checkpoint);
    await userEvent.click(page.getByRole('button', {name: 'Pause Clock'}));
  },
  TEST_TIMEOUT_MS
);

test(
  'rename retains prior view until output commits and isolates a replacement from retired raw references',
  async () => {
    const captured = {ports: [] as readonly MessagePort[]};
    const receive = (event: MessageEvent): void => {
      const port = event.ports[0];
      if (event.data === 'retained-view-reference' && port !== undefined) {
        captured.ports = [...captured.ports, port];
      }
    };
    window.addEventListener('message', receive);
    onTestFinished(() => {
      window.removeEventListener('message', receive);
      for (const port of captured.ports) {
        port.close();
      }
    });
    const source = [
      "import {view} from 'typerion:view';",
      'const document = view.ownerDocument;',
      'const retainedDocument = document;',
      "const surface = retainedDocument.getElementById('surface')!;",
      "surface.textContent = 'Completed output';",
      "document.querySelector('button')!.onclick = () => { surface.textContent = 'Activated old control'; };",
      'const raw = new MessageChannel();',
      'raw.port1.onmessage = event => { const target = retainedDocument.getElementById("surface"); if (target !== null) { target.textContent = String(event.data); } raw.port1.postMessage("mutated"); };',
      `window.parent.postMessage("retained-view-reference", ${JSON.stringify(window.location.origin)}, [raw.port2]);`,
      'export const committed = 1;'
    ].join('\n');
    await renderRunnablePage(`---
typerion: 1
title: 'Retained view'
summary: ''
---

\`\`\`ts {#drawing}
${source}
\`\`\`

\`\`\`html {for=drawing}
<div id="surface" data-view style="min-height: 120px">Shell</div>
<button type="button">Authored control</button>
\`\`\`

\`\`\`ts {#failure}
throw new Error('Offer Retry for this notebook.');
\`\`\`
`);
    const original = page.getByTitle('View of cell drawing');
    await expectViewFrameText(original, 'Completed output');
    await waitForExport('drawing', 'committed', '1');
    await vi.waitFor(() => expect(original.element().getBoundingClientRect().height).toBeGreaterThan(100));
    await vi.waitFor(() => expect(captured.ports.length).toBeGreaterThan(0));
    const oldFrame = original.element() as HTMLIFrameElement;
    const oldWindow = oldFrame.contentWindow;
    const rawReference = captured.ports[0]!;
    await renameCell('drawing', 'middle');
    await renameCell('middle', 'renamed');
    const previous = page.getByTitle('Previous view of cell renamed');
    const staged = page.getByTitle('View of cell renamed', {exact: true});
    expect(previous.element()).toBe(oldFrame);
    expect(staged.element()).not.toBe(oldFrame);
    const replacementWindow = (staged.element() as HTMLIFrameElement).contentWindow;
    expect(oldWindow !== null).toBe(true);
    expect(replacementWindow !== null).toBe(true);
    expect(replacementWindow !== oldWindow).toBe(true);
    expect(oldFrame.name).toBe('');
    expect(oldFrame.tabIndex).toBe(-1);
    expect(getComputedStyle(oldFrame).pointerEvents).toBe('none');
    expect(oldFrame.getAttribute('aria-hidden')).not.toBe('true');
    expect(staged.element().getBoundingClientRect().width).toBeGreaterThan(0);
    expect(
      Math.abs(staged.element().getBoundingClientRect().width - oldFrame.getBoundingClientRect().width)
    ).toBeLessThan(1);
    const stack = staged.element().parentElement!;
    const heldHeight = stack.getBoundingClientRect().height;
    expect(
      Math.abs(staged.element().getBoundingClientRect().width - stack.getBoundingClientRect().width)
    ).toBeLessThan(1);
    await userEvent.click(page.frameLocator(previous).getByRole('button', {name: 'Authored control'}), {
      force: true
    });
    await expectViewFrameText(previous, 'Completed output');
    await mutateRetiredSurface(rawReference, 'Retired raw document');
    await expectViewFrameText(previous, 'Retired raw document');
    await replaceSource('renamed', "export const broken: number = 'not a number';");
    await pressRunAll();
    await expect.element(page.getByText('The notebook has type errors. Fix them to run it.')).toBeVisible();
    expect(previous.element()).toBe(oldFrame);
    await expectViewFrameText(previous, 'Retired raw document');

    await replaceSource(
      'renamed',
      `import {view} from 'typerion:view';\nconst document = view.ownerDocument;\ndocument.body.style.minHeight = '${FAILED_VIEW_HEIGHT_PX}px';\nthrow new Error('The replacement failed.');`
    );
    await pressRunAll();
    await expect
      .element(
        page.getByRole('region', {name: 'Output of cell renamed'}).getByText(/The replacement failed\./)
      )
      .toBeVisible();
    await vi.waitFor(() =>
      expect(staged.element().getBoundingClientRect().height).toBeGreaterThan(heldHeight)
    );
    expect(Math.abs(stack.getBoundingClientRect().height - heldHeight)).toBeLessThan(1);
    expect(previous.element()).toBe(oldFrame);
    await expectViewFrameText(previous, 'Retired raw document');
    const replacement = staged.element();
    const replacementSource = source
      .replace('Completed output', 'Replacement output')
      .replace('committed = 1', 'committed = 2');
    await replaceSource('renamed', replacementSource);
    await pressRunAll();
    await expectViewFrameText(staged, 'Replacement output');
    await waitForExport('renamed', 'committed', '2');
    expect(staged.element()).toBe(replacement);
    expect(oldFrame.isConnected).toBe(false);
    await mutateRetiredSurface(rawReference, 'Late retired redraw');
    await expectViewFrameText(staged, 'Replacement output');

    await renameCell('renamed', 'again');
    const beforeRetry = page.getByTitle('Previous view of cell again').element();
    await replaceSource('again', replacementSource.replace('committed = 2', 'committed = 3'));
    await userEvent.click(page.getByRole('button', {name: 'Retry runtime'}));
    await expectViewFrameText(page.getByTitle('View of cell again', {exact: true}), 'Replacement output');
    await waitForExport('again', 'committed', '3');
    expect(beforeRetry.isConnected).toBe(false);
    await renameCell('again', 'deleted');
    const beforeDelete = page.getByTitle('Previous view of cell deleted').element();
    await userEvent.click(page.getByRole('button', {name: 'Actions for cell deleted'}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Delete', exact: true}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Press again to delete'}));
    await expect.element(page.getByRole('article', {name: 'Cell deleted'})).not.toBeInTheDocument();
    expect(beforeDelete.isConnected).toBe(false);
  },
  TEST_TIMEOUT_MS
);

test.each(['rows', 'match'] as const)(
  'a renamed table restores latest %s picks and accepts later live moves',
  async selection => {
    await renderRunnablePage(`---
typerion: 1
title: 'Renamed picks'
summary: ''
---

\`\`\`ts {#choices}
import {table} from 'typerion:view';
export const picked = table([{id: 'a'}, {id: 'b'}], {select: 'many', key: 'id'});
\`\`\`

\`\`\`ts {#reader}
import {picked} from 'cell:choices';
export const selected = picked.get().map(row => row.id).join(',');
\`\`\`
`);
    await waitForExport('reader', 'selected', '""');
    await userEvent.click(
      page.getByRole('checkbox', {
        name: selection === 'rows' ? 'Select a' : 'Select all rows'
      }),
      {force: true}
    );
    await waitForExport('reader', 'selected', selection === 'rows' ? '"a"' : '"a,b"');
    await renameCell('choices', 'renamed');
    await userEvent.click(page.getByRole('checkbox', {name: 'Select b'}), {force: true});
    await pressRunAll();
    await waitForExport('reader', 'selected', selection === 'rows' ? '"a,b"' : '"a"');
    await expect.element(page.getByRole('checkbox', {name: 'Select a'})).toBeChecked();
    const b = page.getByRole('checkbox', {name: 'Select b'});
    if (selection === 'rows') {
      await expect.element(b).toBeChecked();
    } else {
      await expect.element(b).not.toBeChecked();
    }
    await userEvent.click(b, {force: true});
    await waitForExport('reader', 'selected', selection === 'rows' ? '"a"' : '"a,b"');
  },
  TEST_TIMEOUT_MS
);

test(
  'a Python cell that imports a TypeScript function is refused at the check, so the run never says it again',
  async () => {
    const peaks = await publish(`---
typerion: 1
---

\`\`\`ts {#exports}
export function scale(value: number) {
  return value * 2;
}
\`\`\`
`);
    await renderRunnablePage(
      `---
typerion: 1
title: 'A function into Python'
summary: ''
---

\`\`\`python {#reader}
from typerion.lab.peaks import scale
twice = scale(500)
\`\`\`
`,
      specifier =>
        Promise.resolve(
          specifier === 'typerion:lab/peaks' ? {kind: 'notebook', snapshot: peaks} : {kind: 'missing'}
        )
    );

    await expect
      .element(
        page.getByText(/in typerion:lab\/peaks is TypeScript code, such as a function or a class/).first()
      )
      .toBeInTheDocument();
    expect(document.body.textContent).not.toContain('which only TypeScript cells can import');
  },
  TEST_TIMEOUT_MS
);

test(
  "a draft's Python cell reads a TypeScript notebook it imports, and its TypeScript cell a Python one",
  async () => {
    const typescript = await publish(`---
typerion: 1
---

\`\`\`ts {#exports}
export const peak = 500;
\`\`\`
`);
    const python = await publish(`---
typerion: 1
---

\`\`\`python {#exports}
base = 250
__all__ = ['base']
\`\`\`
`);
    const snapshots = new Map([
      ['typerion:lab/peaks', typescript],
      ['typerion:lab/fits', python]
    ]);
    await renderRunnablePage(
      `---
typerion: 1
title: 'Across languages'
summary: ''
---

\`\`\`python {#reader}
from typerion.lab.peaks import peak
twice = peak * 2
__all__ = ['twice']
\`\`\`

\`\`\`ts {#doubler}
import {base} from 'typerion:lab/fits';
export const doubled = Number(base) * 2;
\`\`\`
`,
      specifier => {
        const snapshot = snapshots.get(specifier);
        return Promise.resolve(snapshot === undefined ? {kind: 'missing'} : {kind: 'notebook', snapshot});
      }
    );

    await expect.poll(() => readExport('reader', 'twice'), {timeout: NATIVE_LOAD_TIMEOUT_MS}).toBe('1000');
    await expect.poll(() => readExport('doubler', 'doubled'), {timeout: NATIVE_LOAD_TIMEOUT_MS}).toBe('500');
  },
  NATIVE_TEST_TIMEOUT_MS
);

test(
  'a draft that imports a notebook runs its Python and R cells beside the import',
  async () => {
    const core = await publish(`---
typerion: 1
---

\`\`\`ts {#base}
export const peak = 500;
\`\`\`
`);
    await renderRunnablePage(
      `---
typerion: 1
title: 'Imports beside Python and R'
summary: ''
---

\`\`\`ts {#reader}
import {peak} from 'typerion:lab/core';
export const twice = peak * 2;
\`\`\`

\`\`\`python {#base}
base = 20
__all__ = ['base']
\`\`\`

\`\`\`python {#derived}
from cell.base import base
total = base + 1
__all__ = ['total']
\`\`\`

\`\`\`r {#plot}
#' @export
scaled <- 3
\`\`\`
`,
      specifier =>
        Promise.resolve(
          specifier === 'typerion:lab/core' ? {kind: 'notebook', snapshot: core} : {kind: 'missing'}
        )
    );

    await waitForExport('reader', 'twice', '1000');
    await expect.poll(() => readExport('derived', 'total'), {timeout: NATIVE_LOAD_TIMEOUT_MS}).toBe('21');
    await expect.poll(() => readExport('plot', 'scaled'), {timeout: NATIVE_LOAD_TIMEOUT_MS}).toBe('3');
  },
  NATIVE_TEST_TIMEOUT_MS
);

test(
  'a draft runs a notebook it imports through another, a control an imported function makes stays with its caller, and a failing imported cell is named by its path',
  async () => {
    const core = await publish(`---
typerion: 1
---

\`\`\`ts {#base}
export const peak = 500;
\`\`\`
`);
    const stars = await publish(`---
typerion: 1
---

\`\`\`ts {#light}
export {peak} from 'typerion:lab/core';
\`\`\`

\`\`\`ts {#exports}
import {slider} from 'typerion:input';
export {peak} from 'cell:light';
export function amount(value: number) {
  return slider({label: 'Amount', min: 0, max: 10, step: 1, value});
}
\`\`\`

\`\`\`toml {.lock}
[imports]
"typerion:lab/core" = "${core.sha256}"
\`\`\`
`);
    const broken = await publish(`---
typerion: 1
---

\`\`\`ts {#light}
throw new Error('The imported cell failed.');
export const peak = 1;
\`\`\`

\`\`\`ts {#exports}
export {peak} from 'cell:light';
\`\`\`
`);
    const snapshots = new Map([
      ['typerion:lab/core', core],
      ['typerion:lab/stars', stars],
      ['typerion:lab/broken', broken]
    ]);
    await renderRunnablePage(
      `---
typerion: 1
title: 'Imports'
summary: ''
---

\`\`\`ts {#reader}
import {peak} from 'typerion:lab/stars';
export const twice = peak * 2;
\`\`\`

\`\`\`ts {#controls}
import {amount} from 'typerion:lab/stars';
export const level = amount(5);
export const seen = level.get();
\`\`\`

\`\`\`ts {#failing}
import {peak} from 'typerion:lab/broken';
export const value = peak;
\`\`\`
`,
      specifier => {
        const snapshot = snapshots.get(specifier);
        return Promise.resolve(snapshot === undefined ? {kind: 'missing'} : {kind: 'notebook', snapshot});
      }
    );

    await waitForExport('reader', 'twice', '1000');
    await waitForExport('controls', 'seen', '5');
    const controls = page.getByRole('article', {name: 'Cell controls'});
    await expect.element(controls.getByRole('slider', {name: 'Amount'})).toBeVisible();
    await nudgeAmount(2);
    await waitForExport('controls', 'seen', '7');
    await waitForExport('reader', 'twice', '1000');
    await expect
      .element(
        page
          .getByRole('article', {name: 'Cell failing'})
          .getByText('Skipped because typerion:lab/broken/light did not finish.')
      )
      .toBeVisible();
  },
  TEST_TIMEOUT_MS
);

test(
  "an R cell's run pins what it installed in the saved lock, from Preview as from Edit, and a rerun saves nothing",
  async () => {
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {runnable: R_PINS_NOTEBOOK}
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="runnable" />
      </AppProvider>
    );
    await screen.getByRole('radio', {name: 'Preview', exact: true}).click();
    await pressRunAll();

    await expect
      .poll(() => readSavedCranPins(host.store), {timeout: NATIVE_LOAD_TIMEOUT_MS})
      .toEqual({
        packages: {glue: {version: expect.any(String), sha256: expect.stringMatching(SHA256)}},
        resolved: expect.objectContaining({
          glue: {version: expect.any(String), sha256: expect.stringMatching(SHA256)}
        })
      });
    const pinned = await readSavedCranPins(host.store);
    await screen.getByRole('radio', {name: 'Edit', exact: true}).click();
    await expect.poll(readRunStamp, {timeout: LOAD_TIMEOUT_MS}).toMatch(RUN_STAMP);
    const firstStamp = readRunStamp();
    await pressRunAll();
    await expect.poll(readRunStamp, {timeout: LOAD_TIMEOUT_MS}).not.toBe(firstStamp);
    await new Promise(resolve => setTimeout(resolve, 2 * SAVE_DELAY_MS));

    expect(await readSavedCranPins(host.store)).toEqual(pinned);
  },
  NATIVE_TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

function readRunStamp(): string | undefined {
  return page.getByRole('region', {name: 'Output of cell greet'}).element().textContent.match(RUN_STAMP)?.[0];
}

async function readSavedCranPins(
  store: NotebookStore
): Promise<{readonly packages: unknown; readonly resolved: unknown} | undefined> {
  const saved = await store.readSaved('runnable');
  const lock = saved === undefined ? undefined : readNotebookFile(saved.text).notebook?.lock;
  return lock === undefined ? undefined : {packages: lock.packages.cran, resolved: lock.resolved.cran};
}

async function renderAdjacentCitations() {
  const parsed = readNotebookFile(`---
typerion: 1
title: 'Adjacent citation navigation'
summary: ''
---

See [@${CITED_SOURCE_KEY}][@${SECOND_CITED_SOURCE_KEY}].

\`\`\`ts {#ready}
export const ready = true;
\`\`\`
`);
  const textCell = parsed.notebook?.cells.find(cell => cell.language === 'md');
  if (parsed.notebook === undefined || textCell === undefined) {
    throw new Error('The adjacent citation fixture must contain a valid prose cell.');
  }
  const notebook = {...parsed.notebook, references: CITATION_SOURCES};
  const onEdit = vi.fn();
  const host = createMemoryHost({sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`});
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <EditorProvider>
        <NotebookView
          notebookId="adjacent-citations"
          notebookStore={host.store}
          readOpeningVersion={() => '1'}
          notebook={notebook}
          notices={null}
          onEdit={onEdit}
          renderFrame={frame => <PageFrame {...frame} />}
        />
      </EditorProvider>
    </AppProvider>
  );
  const sources = screen.getByRole('region', {name: 'Sources', exact: true});
  const editor = sources.getByRole('textbox', {name: 'Notebook sources', exact: true});
  await expect.element(editor).toBeVisible();
  await expect.element(editor).toHaveAttribute('contenteditable', 'true');
  const sourceElement = editor.element();
  if (!(sourceElement instanceof HTMLElement)) {
    throw new Error('The Sources textbox must be an HTML editor element.');
  }
  const sourceView = EditorView.findFromDOM(sourceElement);
  if (sourceView === null) {
    throw new Error('The Sources editor must expose its mounted CodeMirror view.');
  }
  expect(sourceView.state.doc.toString()).toBe(CITATION_SOURCES.replace(/\r\n?/g, '\n'));
  const proseCell = screen.getByRole('article', {name: `Cell ${textCell.name}`, exact: true});
  const first = proseCell.getByRole('link', {name: 'Source 1', exact: true});
  const second = proseCell.getByRole('link', {name: 'Source 2', exact: true});
  await expect.element(first).toBeVisible();
  await expect.element(second).toBeVisible();
  const paragraph = first.element().closest('p');
  if (paragraph === null || !paragraph.contains(second.element())) {
    throw new Error('Both adjacent citations must share their actual rendered paragraph.');
  }
  const citations = [first.element(), second.element()];
  const firstBox = citations[0]!.getBoundingClientRect();
  const secondBox = citations[1]!.getBoundingClientRect();
  expect(secondBox.left).toBeGreaterThanOrEqual(firstBox.right);
  expect(secondBox.top).toBe(firstBox.top);
  return {sources, editor, sourceView, proseCell, paragraph, citations, onEdit};
}

function readCitationLayout(paragraph: HTMLElement, citations: readonly Element[]) {
  const paragraphBox = paragraph.getBoundingClientRect();
  return {
    width: paragraphBox.width,
    height: paragraphBox.height,
    citations: citations.map(citation =>
      [...citation.getClientRects()].map(box => ({
        x: box.left - paragraphBox.left,
        y: box.top - paragraphBox.top,
        width: box.width,
        height: box.height
      }))
    )
  };
}

function computeCitationMiss(citation: Element, paragraph: HTMLElement, side: 'above' | 'below') {
  const box = citation.getBoundingClientRect();
  const paragraphBox = paragraph.getBoundingClientRect();
  const point = {
    x: box.left + box.width / 2,
    y:
      side === 'above'
        ? Math.min(box.top, paragraphBox.top) - CITATION_MISS_PX
        : Math.max(box.bottom, paragraphBox.bottom) + CITATION_MISS_PX
  };
  if (side === 'above') {
    expect(point.y).toBeLessThan(paragraphBox.top);
    expect(point.y).toBeLessThan(box.top);
  } else {
    expect(point.y).toBeGreaterThan(paragraphBox.bottom);
    expect(point.y).toBeGreaterThan(box.bottom);
  }
  return point;
}

async function tapInlinePoint(point: {readonly x: number; readonly y: number}): Promise<void> {
  // Like the shared pointer fixture, CDP input uses the runner window, not its scaled test frame.
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  const touchPoint = {
    x: (frame?.left ?? 0) + point.x * scale,
    y: (frame?.top ?? 0) + point.y * scale
  };
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [touchPoint]});
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}

function readEditorView(cellName: string): EditorView {
  const content = document.querySelector<HTMLElement>(`.cm-content[aria-label="Source of cell ${cellName}"]`);
  if (content === null) {
    throw new Error(`The source editor for ${cellName} must be mounted.`);
  }
  const view = EditorView.findFromDOM(content);
  if (view === null) {
    throw new Error(`The source editor for ${cellName} must own a real CodeMirror view.`);
  }
  return view;
}

function readSelectedText(cellName: string): string {
  const view = readEditorView(cellName);
  const selected = view.state.selection.main;
  return view.state.sliceDoc(selected.from, selected.to);
}

function notebookWithCell(name: string, source: string): string {
  return `---\ntyperion: 1\ntitle: 'Reader state'\nsummary: ''\n---\n\n\`\`\`ts {#${name}}\n${source}\n\`\`\`\n`;
}

function readExport(cellName: string, exportName: string): string | undefined {
  const cell = page.getByRole('article', {name: `Cell ${cellName}`}).element();
  const rows = cell.querySelectorAll('[role="group"][aria-label="Exports"] li');
  return (
    [...rows].find(row => row.firstElementChild?.textContent === exportName)?.lastElementChild?.textContent ??
    undefined
  );
}

async function waitForExport(cellName: string, exportName: string, value: string): Promise<void> {
  await expect.poll(() => readExport(cellName, exportName), {timeout: LOAD_TIMEOUT_MS}).toBe(value);
}

async function renameCell(from: string, to: string): Promise<void> {
  await userEvent.click(page.getByRole('button', {name: from, exact: true}));
  await userEvent.fill(page.getByRole('textbox', {name: 'Cell name'}), to);
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('article', {name: `Cell ${to}`})).toBeVisible();
}

async function nudgeAmount(steps: number): Promise<void> {
  (page.getByRole('slider', {name: 'Amount'}).element() as HTMLElement).focus();
  const key = steps < 0 ? '{ArrowLeft}' : '{ArrowRight}';
  await userEvent.keyboard(key.repeat(Math.abs(steps)));
}

async function replaceSource(cellName: string, source: string): Promise<void> {
  const content = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(`.cm-content[aria-label="Source of cell ${cellName}"]`);
    expect(found).not.toBeNull();
    return found!;
  });
  const view = EditorView.findFromDOM(content);
  expect(view).not.toBeNull();
  view!.dispatch({changes: {from: 0, to: view!.state.doc.length, insert: source}});
}

async function mutateRetiredSurface(port: MessagePort, text: string): Promise<void> {
  const mutated = createDeferred<void>();
  port.onmessage = () => mutated.resolve();
  port.postMessage(text);
  await mutated.promise;
}

async function publish(source: string): Promise<PublishedNotebookSnapshot> {
  return {source, manifest: [], sha256: await computePublishedNotebookHash(source, [])};
}
