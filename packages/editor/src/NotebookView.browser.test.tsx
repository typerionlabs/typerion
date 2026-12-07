import '#/index.css';
import {completionStatus} from '@codemirror/autocomplete';
import {EditorView} from '@codemirror/view';
import {QueryClient} from '@tanstack/react-query';
import type * as CompilerModule from '@typerionlabs/compiler/browser';
import type {NotebookChecker} from '@typerionlabs/compiler/browser';
import {computePublishedNotebookHash, readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Notebook, PublishedNotebookSnapshot} from '@typerionlabs/format';
import {RUNTIME_LOAD_MS} from '@typerionlabs/runtime';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {
  CITATION_SOURCES,
  CITED_SOURCE_ENTRY,
  CITED_SOURCE_KEY,
  expectNearMissEditsProse
} from '#/adjacentCitations.fixture.tsx';
import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {SAVE_DELAY_MS} from '#/draftSaver.ts';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import {NotebookView} from '#/NotebookView.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {prepareArticleText} from '#/readerPreparation.ts';
import {expectViewFrameText, pressRunAll, renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {renderTextTemplate} from '#/textRendering.ts';
import type {EditorHost, NotebookStore} from '#/types/host.ts';
import {readInspectedValue} from '#/valueInspector.fixture.ts';
import {DESKTOP_WIDTH, resizeViewport} from '#/viewport.fixture.ts';

vi.mock('#/textRendering.ts', {spy: true});

/*
 * Types.
 */

type CheckAnswer = Awaited<ReturnType<NotebookChecker['check']>>;

type HeldCheck = {
  readonly checkCanHold: (notebook: Notebook) => boolean;
  readonly release: Promise<CheckAnswer | undefined>;
  readonly onAnswer: (answer: CheckAnswer) => void;
};

type RenameAnswer = Awaited<ReturnType<NotebookChecker['rename']>>;

type HeldRename = {
  readonly release: Promise<void>;
  readonly onAnswer: (answer: RenameAnswer) => void;
  delivery: Promise<RenameAnswer> | undefined;
};

type SwitchFrame = {
  readonly hasCheckLine: boolean;
  readonly hasReader: boolean;
  readonly proseTop: number | undefined;
  readonly titleLeft: number | undefined;
};

type CheckMeasurement = {
  readonly notebook: Notebook;
  readonly durationMs: number;
};

/*
 * Constants.
 */

const LOAD_TIMEOUT_MS = 30_000;
/** Pyodide and webR each load on a cell's first run, which takes far longer than a JavaScript cell. */
const NATIVE_LOAD_TIMEOUT_MS = 150_000;
const NATIVE_TEST_TIMEOUT_MS = 240_000;
const TEST_TIMEOUT_MS = 60_000;
const DATA_EDIT_PAUSE_MS = 300;
const DATA_CHECK_REFUSAL = 'The checker stopped before the data run.';
const FIRST_DATA_ROW_INDEX = 1;
const AMOUNT_FIELD_INDEX = 1;
/** The appended replacement must sit above its existing reader. */
const REPLACEMENT_INPUT_MOVE_COUNT = 3;
const CITATION_FOCUS_TIMEOUT_MS = 2_000;
const METADATA_PUBLICATION_TIMEOUT_MS = 2_000;
const LANGUAGE_FOCUS_TIMEOUT_MS = 5_000;
const FAILED_VIEW_HEIGHT_PX = 600;
const MODE_KEYS = '{ControlOrMeta>}e{/ControlOrMeta}';
const OPENING_PROSE = 'The opening paragraph of the notebook.';
/** Frames a mode switch is sampled for after its destination appears, long enough to see a late move. */
const SETTLED_FRAMES = 20;
/** Phone, tablet, small laptop, desktop and wide desktop widths. */
const HEADING_WIDTHS = [390, 768, 1024, 1440, 2000];
const EDGE_TOLERANCE_PX = 1;
const SHA256 = /^[0-9a-f]{64}$/;
const RUN_STAMP = /Ran at [\d.]+/;

const FIRST_CHECK_MS = 120_000;
const CHECK_RECOVERY_MS = 30_000;
const STACK_OVERFLOW_TERMS = 2000;
const RESTING_SOURCE = 'export const ok = 1;';
const STACK_OVERFLOW_SOURCE = `export const x = ${Array.from({length: STACK_OVERFLOW_TERMS}, () => '1').join(' + ')};`;
const WARM_EDITS = ['const a = 1;', 'const b = a + 1;', 'const c = ok;'] as const;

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

/** The article's look-ahead, within which a held cell starts before it scrolls into view. */
const LOAD_AHEAD_PX = 400;

/** Inside the look-ahead, and still below the window. */
const NEAR_SCREEN_GAP_PX = 200;

/** Prose long enough that a cell after it starts well past the look-ahead. */
const FAR_PROSE = Array.from({length: 120}, (_, index) => `Paragraph ${index}: the article continues.`).join(
  '\n\n'
);

/** `reader` reads `source`, and `apart` reads nothing. */
const SIT_OUT_NOTEBOOK = `---
typerion: 1
title: 'Sitting out'
summary: ''
---

\`\`\`ts {#source}
export const base = 1;
\`\`\`

\`\`\`ts {#reader}
import {base} from 'cell:source';
export const twice = base * 2;
\`\`\`

\`\`\`ts {#apart}
export const apart = 3;
\`\`\`
`;

const SLIDER_SOURCE = [
  "import {slider} from 'typerion:input';",
  "export const amount = slider({label: 'Amount', min: 0, max: 10, step: 1, value: 5});",
  'export const seen = amount.get();'
].join('\n');

const checkDelivery = vi.hoisted(() => ({current: undefined as HeldCheck | undefined}));
const renameDelivery = vi.hoisted(() => ({current: undefined as HeldRename | undefined}));
const checkMeasurements = vi.hoisted(() => ({current: undefined as CheckMeasurement[] | undefined}));

vi.mock('@typerionlabs/compiler/browser', async original => {
  const actual = await original<typeof CompilerModule>();
  return {
    ...actual,
    createNotebookChecker: (...options: Parameters<typeof actual.createNotebookChecker>) => {
      const checker = actual.createNotebookChecker(...options);
      return {
        ...checker,
        check: (...args: Parameters<NotebookChecker['check']>) => {
          const held = checkDelivery.current;
          const isHeld = held?.checkCanHold(args[0]) ?? false;
          if (isHeld) {
            checkDelivery.current = undefined;
          }
          const measurements = checkMeasurements.current;
          if (measurements === undefined && !isHeld) {
            return checker.check(...args);
          }
          const startedAt = performance.now();
          return checker.check(...args).then(async outcome => {
            if (measurements !== undefined && outcome.kind === 'checked') {
              measurements.push({notebook: args[0], durationMs: performance.now() - startedAt});
            }
            if (!isHeld || held === undefined) {
              return outcome;
            }
            held.onAnswer(outcome);
            return (await held.release) ?? outcome;
          });
        },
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

/** A sandbox origin at a port nothing serves, whose frame never says it's ready. */
const SILENT_SANDBOX_ORIGIN = 'http://silent.localhost:9';

const SILENT_NOTEBOOK = `---
typerion: 1
title: 'Silent'
summary: ''
---

\`\`\`ts {#value}
export const value = 1;
\`\`\`
`;

/** Room past the runtime's load time for the page to draw the sentence. */
const LOAD_MARGIN_MS = 5000;

/*
 * Tests.
 */

test(
  'warm edits check faster than the first real worker check',
  {tags: ['@timing'], timeout: FIRST_CHECK_MS * 2},
  async () => {
    const measurements: CheckMeasurement[] = [];
    checkMeasurements.current = measurements;
    onTestFinished(() => {
      checkMeasurements.current = undefined;
    });
    const screen = await renderRunnablePage(notebookWithCell('torture', RESTING_SOURCE));
    const editor = screen.getByRole('textbox', {name: 'Source of cell torture', exact: true});
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: FIRST_CHECK_MS})
      .toBeVisible();
    await vi.waitFor(() => readEditorView('torture'));
    const first = await waitForCheckMeasurement(measurements, RESTING_SOURCE);
    const warmMs: number[] = [];
    for (const [index] of WARM_EDITS.entries()) {
      const source = [RESTING_SOURCE, ...WARM_EDITS.slice(0, index + 1)].join('\n');
      await userEvent.click(editor);
      await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}');
      await userEvent.fill(editor, source);
      const measured = await waitForCheckMeasurement(measurements, source);
      await expect.element(screen.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
      warmMs.push(measured.durationMs);
      expect(measured.durationMs).toBeLessThan(first.durationMs);
    }
    console.info('CHECKER_TIMINGS', JSON.stringify({firstMs: first.durationMs, warmMs}));
  }
);

test(
  'rechecks that settle on the same outcome say nothing new to screen readers',
  async () => {
    const measurements: CheckMeasurement[] = [];
    checkMeasurements.current = measurements;
    onTestFinished(() => {
      checkMeasurements.current = undefined;
    });
    const screen = await renderRunnablePage(notebookWithCell('torture', RESTING_SOURCE));
    const editor = screen.getByRole('textbox', {name: 'Source of cell torture', exact: true});
    const line = screen.getByRole('status').filter({hasText: /^No type errors$/});
    await expect.element(line, {timeout: FIRST_CHECK_MS}).toBeVisible();
    await vi.waitFor(() => readEditorView('torture'));
    const region = line.element();
    const heard: string[] = [readHeardText(region)];
    const observer = new MutationObserver(() => {
      const text = readHeardText(region);
      if (text !== heard.at(-1)) {
        heard.push(text);
      }
    });
    observer.observe(region, {subtree: true, childList: true, characterData: true});
    onTestFinished(() => observer.disconnect());

    for (const [index] of WARM_EDITS.slice(0, 2).entries()) {
      const source = [RESTING_SOURCE, ...WARM_EDITS.slice(0, index + 1)].join('\n');
      await userEvent.click(editor);
      await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}');
      await userEvent.fill(editor, source);
      await waitForCheckMeasurement(measurements, source);
      await expect.element(line).toBeVisible();
    }

    expect(heard).toEqual(['No type errors']);
  },
  FIRST_CHECK_MS * 2
);

test(
  'a real checker stack overflow says it crashed and a native undo checks again',
  async () => {
    const screen = await renderRunnablePage(notebookWithCell('torture', RESTING_SOURCE));
    const editor = screen.getByRole('textbox', {name: 'Source of cell torture', exact: true});
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: FIRST_CHECK_MS})
      .toBeVisible();
    await vi.waitFor(() => readEditorView('torture'));
    await userEvent.click(editor);
    await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}');
    await userEvent.fill(editor, STACK_OVERFLOW_SOURCE);
    await expect.poll(() => readEditorView('torture').state.doc.toString()).toBe(STACK_OVERFLOW_SOURCE);
    await expect
      .element(screen.getByRole('status').filter({hasText: /crashed/i}), {timeout: FIRST_CHECK_MS})
      .toBeVisible();
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
    await expect.poll(() => readEditorView('torture').state.doc.toString()).toBe(RESTING_SOURCE);
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: CHECK_RECOVERY_MS})
      .toBeVisible();
  },
  FIRST_CHECK_MS * 2
);

test(
  'ignoring a type error writes one comment above its line, and one undo takes it back',
  async () => {
    const source = 'export function total() {\n  const n = 1;\n  return n.foo + n.bar;\n}';
    const ignored =
      'export function total() {\n  const n = 1;\n  // @ts-expect-error\n  return n.foo + n.bar;\n}';
    const screen = await renderRunnablePage(notebookWithCell('typed', source));
    const ignores = screen
      .getByRole('list', {name: 'Type errors'})
      .getByRole('button', {name: 'Ignore this error on this line', exact: true});
    await expect.element(ignores.first(), {timeout: FIRST_CHECK_MS}).toBeVisible();
    expect(ignores.elements()).toHaveLength(2);

    await userEvent.click(ignores.first());
    await expect.poll(() => readEditorView('typed').state.doc.toString()).toBe(ignored);
    await expect
      .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {timeout: CHECK_RECOVERY_MS})
      .toBeVisible();

    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
    await expect.poll(() => readEditorView('typed').state.doc.toString()).toBe(source);
    await expect.element(ignores.first(), {timeout: CHECK_RECOVERY_MS}).toBeVisible();
  },
  FIRST_CHECK_MS * 2
);

test(
  'a selected store scopes the runtime and both editor and reader view frames',
  async () => {
    await resizeViewport(DESKTOP_WIDTH);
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
    await userEvent.click(screen.getByRole('radio', {name: 'Preview', exact: true}).element());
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
    await expect.element(screen.getByText(/^First definition\./)).toBeVisible();
    await expect.element(screen.getByText(/^Second definition\./)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell first'}));
    const editor = screen.getByRole('textbox', {name: 'Source of cell first'});
    await expect.element(editor).toBeVisible();
    await vi.waitFor(() =>
      expect(screen.container.querySelector('.cm-content[aria-label="Source of cell first"]')).not.toBeNull()
    );
    await expect.element(screen.getByText(/^First definition\./)).toBeVisible();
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
    await expect.element(screen.getByText(/^First definition\./)).toBeVisible();
    pending.resolve();
    await expect
      .element(screen.getByText('This text can’t be rendered. Its Markdown source is shown below.'))
      .toBeVisible();
    await expect.element(screen.getByText(/^First definition\./)).not.toBeInTheDocument();
    await expect
      .element(screen.getByText(/^Second definition\./), {timeout: METADATA_PUBLICATION_TIMEOUT_MS})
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
    await expect.element(screen.getByText(/^Second definition\./)).toBeVisible();
    pendingRecovery.resolve();
    await expect.element(screen.getByText(/^Recovered definition\./)).toBeVisible();
    await expect.element(screen.getByText(/^Second definition\./)).not.toBeInTheDocument();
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
            opening={{
              notebook,
              text: await prepareArticleText({
                cells: notebook.cells.map(cell => ({id: cell.name, cell})),
                references: notebook.references
              })
            }}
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

test(
  'an inline citation near miss from a fine mouse keeps the normal prose-edit action instead of navigating sources',
  async () => {
    expect(matchMedia('(pointer: fine)').matches).toBe(true);
    await expectNearMissEditsProse([]);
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
            opening={{
              notebook,
              text: await prepareArticleText({
                cells: notebook.cells.map(cell => ({id: cell.name, cell})),
                references: notebook.references
              })
            }}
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
    await userEvent.click(screen.getByRole('menuitem', {name: 'Confirm delete', exact: true}));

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
    // Scoped to the grid, since the exports' tree holds cells whose names hold the same digit.
    await userEvent.dblClick(grid.getByRole('gridcell', {name: count.textContent, exact: true}));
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
    await resizeViewport(DESKTOP_WIDTH);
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
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}).element());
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
    await userEvent.click(mode.getByRole('radio', {name: 'Edit', exact: true}).element());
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
  'the heading and check line change with the cells, so each mode switch moves the opening prose and title once',
  async () => {
    await resizeViewport(DESKTOP_WIDTH);
    await renderRunnablePage(`---
typerion: 1
title: One step
summary: 'A switch that moves once.'
---

<!-- cell intro -->

${OPENING_PROSE}

\`\`\`ts {#calc}
export const total = 1;
\`\`\`
`);
    await expect.element(page.getByText('No type errors', {exact: true})).toBeVisible();
    const mode = page.getByRole('radiogroup', {name: 'Mode', exact: true});

    const toPreview = await sampleModeSwitch(async () => {
      await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}).element());
    }, 'read');
    const toEdit = await sampleModeSwitch(async () => {
      await userEvent.click(mode.getByRole('radio', {name: 'Edit', exact: true}).element());
    }, 'edit');
    for (const frames of [toPreview, toEdit]) {
      expect(frames.filter(frame => frame.hasCheckLine && frame.hasReader)).toEqual([]);
      expect(countMoves(frames.map(frame => frame.proseTop))).toBe(1);
      expect(countMoves(frames.map(frame => frame.titleLeft))).toBe(1);
      // The title moves in the frame the cells change in, never a frame apart.
      const swap = frames.findIndex(frame => frame.hasReader !== frames[0]!.hasReader);
      expect(frames[swap]!.titleLeft).not.toBe(frames[swap - 1]!.titleLeft);
    }
  },
  TEST_TIMEOUT_MS
);

test(
  'Preview starts the title and description where its prose does, and Edit keeps them on the cell frames',
  async () => {
    await renderRunnablePage(`---
typerion: 1
title: Aligned
summary: 'A description that sits with the prose.'
---

<!-- cell intro -->

${OPENING_PROSE}

\`\`\`ts {#calc}
export const total = 1;
\`\`\`
`);
    await expect.element(page.getByText('No type errors', {exact: true})).toBeVisible();
    const mode = page.getByRole('radiogroup', {name: 'Mode', exact: true, includeHidden: true});
    for (const width of HEADING_WIDTHS) {
      await resizeViewport(width);
      const title = document.querySelector('h1')!.getBoundingClientRect().left;
      const frame = document.querySelector('[data-draft-cells] li[data-cell]')!.getBoundingClientRect().left;
      expect(Math.abs(title - frame), `Edit at ${width}`).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    }
    await resizeViewport(DESKTOP_WIDTH);
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}).element());
    await expect.poll(() => readSwitchFrame().hasReader).toBe(true);
    for (const width of HEADING_WIDTHS) {
      await resizeViewport(width);
      const prose = [...document.querySelectorAll('[data-draft-cells] [data-text-prose] p')].find(
        element => element.closest('[inert]') === null
      )!;
      const proseLeft = readTextLeft(prose);
      expect(
        Math.abs(readTextLeft(document.querySelector('h1')!) - proseLeft),
        `title at ${width}`
      ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
      expect(
        Math.abs(readTextLeft(document.querySelector('header > p')!) - proseLeft),
        `description at ${width}`
      ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    }
  },
  TEST_TIMEOUT_MS
);

test(
  'Preview flushes a pending text control before its mode shortcut returns to Edit',
  async () => {
    await resizeViewport(DESKTOP_WIDTH);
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
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}).element());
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
    await resizeViewport(DESKTOP_WIDTH);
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
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}).element());
    await expect
      .element(screen.getByRole('textbox', {name: 'Source of cell controls'}))
      .not.toBeInTheDocument();
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).not.toBeInTheDocument();
    await expect
      .element(screen.getByLabelText('Values of cell controls', {exact: true}))
      .not.toBeInTheDocument();

    await userEvent.click(mode.getByRole('radio', {name: 'Edit', exact: true}).element());
    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell controls'}));
    await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'Code', exact: true}));
    await userEvent.keyboard('{Escape}');
    await expect
      .poll(readSavedCells, {timeout: LOAD_TIMEOUT_MS})
      .toEqual(notebook.cells.map(cell => ({...cell, read: ['code']})));
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}).element());
    const code = screen.getByRole('group', {name: 'TypeScript source', exact: true});
    await expect.element(code).toBeVisible();
    expect(code.element().textContent).toBe(SLIDER_SOURCE);
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).not.toBeInTheDocument();

    await userEvent.click(mode.getByRole('radio', {name: 'Edit', exact: true}).element());
    await userEvent.click(screen.getByRole('button', {name: 'Actions for cell controls'}));
    await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'Output', exact: true}));
    await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'Code', exact: true}));
    await userEvent.keyboard('{Escape}');
    await expect.poll(readSavedCells, {timeout: LOAD_TIMEOUT_MS}).toEqual(notebook.cells);
    await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}).element());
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
    await waitForExport('renamed', 'seen', '8');

    await replaceSource('renamed', 'export const broken: number = ;');
    await pressRunAll();
    await expect
      .element(page.getByRole('status').filter({hasText: 'Fix type errors in 1 cell to run'}))
      .toBeVisible();
    expect(readExport('renamed', 'seen')).toBe('8');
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
    await userEvent.click(page.getByRole('menuitem', {name: 'Confirm delete'}));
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
  'an unedited rename keeps its live view and value without a run, and a move upstream redraws it once',
  async () => {
    await renderRunnablePage(`---
typerion: 1
title: 'Kept view'
summary: ''
---

\`\`\`ts {#source}
${SLIDER_SOURCE}
\`\`\`

\`\`\`ts {#drawing}
import {view} from 'typerion:view';
import {seen} from 'cell:source';
const store = globalThis as unknown as {drawingRuns?: number};
const runs = (store.drawingRuns = (store.drawingRuns ?? 0) + 1);
export const token = String(Math.random());
view.textContent = 'Drawn ' + seen + ' on run ' + runs;
export const drawn = runs;
\`\`\`

\`\`\`html {for=drawing}
<div data-view style="min-height: 60px">Shell</div>
\`\`\`
`);
    const original = page.getByTitle('View of cell drawing');
    await expectViewFrameText(original, 'Drawn 5 on run 1');
    const frame = original.element();
    const token = readExport('drawing', 'token');

    await renameCell('drawing', 'middle');
    await renameCell('middle', 'renamed');
    const kept = page.getByTitle('View of cell renamed', {exact: true});
    expect(kept.element()).toBe(frame);
    await expect.element(page.getByTitle('Previous view of cell renamed')).not.toBeInTheDocument();
    await expect.element(page.getByText('Code changed')).not.toBeInTheDocument();
    expect(readExport('renamed', 'drawn')).toBe('1');
    expect(readExport('renamed', 'token')).toBe(token);

    await nudgeAmount(1);
    await expectViewFrameText(kept, 'Drawn 6 on run 2');
    await waitForExport('renamed', 'drawn', '2');
    expect(kept.element()).toBe(frame);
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
    // An edited cell is renamed without a run, so its prior view stays until a replacement commits.
    await replaceSource('drawing', 'export const broken: number = ;');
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
    await pressRunAll();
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

    // An edited cell is renamed without a run, so its prior view stays until a replacement commits.
    await replaceSource('renamed', replacementSource.replace('committed = 2', 'committed = 3'));
    await renameCell('renamed', 'again');
    const beforeRetry = page.getByTitle('Previous view of cell again').element();
    await userEvent.click(page.getByRole('button', {name: 'Try again'}));
    await expectViewFrameText(page.getByTitle('View of cell again', {exact: true}), 'Replacement output');
    await waitForExport('again', 'committed', '3');
    expect(beforeRetry.isConnected).toBe(false);
    await replaceSource('again', replacementSource.replace('committed = 2', 'committed = 4'));
    await renameCell('again', 'deleted');
    const beforeDelete = page.getByTitle('Previous view of cell deleted').element();
    await userEvent.click(page.getByRole('button', {name: 'Actions for cell deleted'}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Delete', exact: true}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Confirm delete'}));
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
    await resizeViewport(DESKTOP_WIDTH);
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {runnable: R_PINS_NOTEBOOK}
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="runnable" />
      </AppProvider>
    );
    await userEvent.click(screen.getByRole('radio', {name: 'Preview', exact: true}));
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
    await userEvent.click(screen.getByRole('radio', {name: 'Edit', exact: true}).element());
    await expect.poll(readRunStamp, {timeout: LOAD_TIMEOUT_MS}).toMatch(RUN_STAMP);
    const firstStamp = readRunStamp();
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await pressRunAll();
    await expect.poll(readRunStamp, {timeout: LOAD_TIMEOUT_MS}).not.toBe(firstStamp);
    await vi.advanceTimersByTimeAsync(2 * SAVE_DELAY_MS);

    expect(await readSavedCranPins(host.store)).toEqual(pinned);
  },
  NATIVE_TEST_TIMEOUT_MS
);

test(
  'a runtime that never loads says so after 15 s with Try again, and a retry waits afresh',
  async () => {
    const host = createMemoryHost({
      sandboxOrigin: SILENT_SANDBOX_ORIGIN,
      notebooks: {silent: SILENT_NOTEBOOK}
    });
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="silent" />
      </AppProvider>
    );

    await expect
      .element(screen.getByRole('status').filter({hasText: 'The notebook couldn’t start.'}), {
        timeout: RUNTIME_LOAD_MS + LOAD_MARGIN_MS
      })
      .toBeVisible();
    await userEvent.click(screen.getByRole('button', {name: 'Try again'}));

    await expect
      .element(screen.getByRole('status').filter({hasText: 'The notebook couldn’t start.'}))
      .not.toBeInTheDocument();
    await expect.element(screen.getByRole('button', {name: 'Try again'})).not.toBeInTheDocument();
  },
  RUNTIME_LOAD_MS * 2
);

test('only the first cell with an output says how to run it, and every empty output keeps its height', async () => {
  const host = createMemoryHost({
    sandboxOrigin: SILENT_SANDBOX_ORIGIN,
    notebooks: {
      hints: `---
typerion: 1
title: 'Hints'
summary: ''
---

<!-- cell intro -->
Words first.

\`\`\`ts {#first}
export const first = 1;
\`\`\`

\`\`\`ts {#second}
export const second = 2;
\`\`\`
`
    }
  });
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <DraftPage id="hints" />
    </AppProvider>
  );
  const first = screen.getByRole('region', {name: 'Output of cell first'});
  const second = screen.getByRole('region', {name: 'Output of cell second'});
  await expect.poll(() => (first.element() as HTMLElement).innerText).toMatch(/runs this cell/);
  expect((second.element() as HTMLElement).innerText).not.toMatch(/runs this cell/);
  expect(second.element().getBoundingClientRect().height).toBe(
    first.element().getBoundingClientRect().height
  );
});

test(
  'a clean cell runs beside a cell with a syntax error, whose reader waits on it with its last output until the fix runs',
  async () => {
    await renderRunnablePage(SIT_OUT_NOTEBOOK);
    await waitForExport('reader', 'twice', '2');
    await waitForExport('apart', 'apart', '3');

    await replaceSource('source', 'export const base: number = ;');
    await replaceSource('apart', 'export const apart = 4;');
    await pressRunAll();

    await waitForExport('apart', 'apart', '4');
    await expect.element(readStatus('reader')).toHaveAttribute('title', 'Waiting on source');
    await expect.element(readStatus('source')).toHaveAttribute('title', '1 type error');
    expect(readExport('reader', 'twice')).toBe('2');
    // The wait goes to the error it waits on, in the code of the cell it names.
    await page
      .getByRole('article', {name: 'Cell reader'})
      .getByRole('button', {name: 'Waiting on source'})
      .click();
    await vi.waitFor(() => {
      const view = readEditorView('source');
      expect(view.hasFocus).toBe(true);
      expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(';');
    });

    await replaceSource('source', 'export const base = 5;');
    await pressRunAll();

    await waitForExport('reader', 'twice', '10');
    await expect.element(readStatus('reader')).toHaveAttribute('title', expect.stringMatching(/^Ran in /));
  },
  TEST_TIMEOUT_MS
);

test(
  'a cell with a type error runs, and its readers with it, while its header keeps the error in view',
  async () => {
    await renderRunnablePage(SIT_OUT_NOTEBOOK);
    await waitForExport('reader', 'twice', '2');

    await replaceSource('source', "export const base: number = '21' as unknown as string;");
    await pressRunAll();

    await waitForExport('source', 'base', '"21"');
    await waitForExport('reader', 'twice', '42');
    await expect.element(readStatus('source')).toHaveAttribute('title', '1 type error');
    await expect.element(readStatus('reader')).toHaveAttribute('title', expect.stringMatching(/^Ran in /));
    const source = page.getByRole('article', {name: 'Cell source'});
    await expect.element(source.getByRole('list', {name: 'Type errors'}).getByRole('listitem')).toBeVisible();
    await expect.element(source.getByText('Fix errors to run again')).not.toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

test(
  'a view cell below a cell that gets a syntax error keeps its frame and last drawing, and waits on that cell, while the rest runs',
  async () => {
    await renderRunnablePage(`---
typerion: 1
title: 'Held view'
summary: ''
---

\`\`\`ts {#source}
export const base = 1;
\`\`\`

\`\`\`ts {#drawing}
import {view} from 'typerion:view';
import {base} from 'cell:source';
view.ownerDocument.getElementById('surface')!.textContent = \`Drawn from \${base}\`;
export const drawn = base;
\`\`\`

\`\`\`html {for=drawing}
<div id="surface" data-view style="min-height: 120px">Shell</div>
\`\`\`

\`\`\`ts {#apart}
export const apart = 3;
\`\`\`
`);
    const frame = page.getByTitle('View of cell drawing', {exact: true});
    await expectViewFrameText(frame, 'Drawn from 1');
    const drawnFrame = frame.element();

    await replaceSource('source', 'export const base: number = ;');
    await replaceSource('apart', 'export const apart = 4;');
    await pressRunAll();

    await waitForExport('apart', 'apart', '4');
    await expect.element(readStatus('drawing')).toHaveAttribute('title', 'Waiting on source');
    expect(frame.element()).toBe(drawnFrame);
    await expectViewFrameText(frame, 'Drawn from 1');
    expect(readExport('drawing', 'drawn')).toBe('1');

    await replaceSource('source', 'export const base = 2;');
    await replaceSource('drawing', 'export const drawn = ;');
    await replaceSource('apart', 'export const apart = 5;');
    await pressRunAll();

    await waitForExport('apart', 'apart', '5');
    expect(frame.element()).toBe(drawnFrame);
    await expectViewFrameText(frame, 'Drawn from 1');
    expect(readExport('drawing', 'drawn')).toBe('1');

    await replaceSource(
      'drawing',
      [
        "import {view} from 'typerion:view';",
        "import {base} from 'cell:source';",
        "view.ownerDocument.getElementById('surface')!.textContent = `Drawn from ${base}`;",
        'export const drawn = base;'
      ].join('\n')
    );
    await pressRunAll();

    await expectViewFrameText(frame, 'Drawn from 2');
    await waitForExport('drawing', 'drawn', '2');
    await expect.element(readStatus('drawing')).toHaveAttribute('title', expect.stringMatching(/^Ran in /));
  },
  TEST_TIMEOUT_MS
);

test(
  'Preview remounts a far view and redraws before it scrolls into view',
  async () => {
    const draw = (version: number) =>
      [
        "import {view} from 'typerion:view';",
        `view.ownerDocument.getElementById('surface')!.textContent = 'Version ${version}';`
      ].join('\n');
    const screen = await renderRunnablePage(`---
typerion: 1
title: 'Held far view'
summary: ''
---

\`\`\`ts {#top}
export const top = 1;
\`\`\`

<!-- cell distance -->

${FAR_PROSE}

\`\`\`ts {#far}
${draw(1)}
\`\`\`

\`\`\`html {for=far}
<div id="surface" data-view style="min-height: 120px">Shell</div>
\`\`\`
`);
    const frame = page.getByTitle('View of cell far', {exact: true});
    await expectViewFrameText(frame, 'Version 1');
    const editFrame = frame.element();
    await replaceSource('far', draw(2));
    window.scrollTo({top: 0, behavior: 'instant'});

    await screen.getByRole('button', {name: 'More actions', exact: true}).click();
    await screen
      .getByRole('menu', {name: 'More actions', exact: true})
      .getByRole('menuitemradio', {name: 'Preview', exact: true})
      .click();

    await expect.element(screen.getByRole('textbox', {name: 'Source of cell far'})).not.toBeInTheDocument();
    expect(frame.element().getBoundingClientRect().top).toBeGreaterThan(window.innerHeight + LOAD_AHEAD_PX);
    expect(editFrame.isConnected).toBe(false);
    window.scrollBy({
      top: frame.element().getBoundingClientRect().top - window.innerHeight - NEAR_SCREEN_GAP_PX,
      behavior: 'instant'
    });
    await expectViewFrameText(frame, 'Version 2');
    expect(page.getByTitle('Previous view of cell far', {exact: true}).query()).toBeNull();
    expect(frame.element().getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
  },
  TEST_TIMEOUT_MS
);

test(
  'a data cell with a value that doesn’t fit its column holds back the cell that reads it, while the rest runs',
  async () => {
    await renderRunnablePage(`---
typerion: 1
title: 'Misfit stars'
summary: ''
---

\`\`\`csv {#stars types="mass:number"}
name,mass
Rigel,heavy
\`\`\`

\`\`\`ts {#count}
import {rows} from 'cell:stars';
export const total = rows.length;
\`\`\`

\`\`\`ts {#apart}
export const apart = 3;
\`\`\`
`);

    await waitForExport('apart', 'apart', '3');
    await expect.element(readStatus('count')).toHaveAttribute('title', 'Waiting on stars');
    expect(readExport('count', 'total')).toBeUndefined();

    // Each status goes to the value that doesn't fit, from the cell held back and from its own header.
    const stars = page.getByRole('article', {name: 'Cell stars'});
    const misfit = stars.getByRole('gridcell', {name: 'heavy', exact: true});
    await page
      .getByRole('article', {name: 'Cell count'})
      .getByRole('button', {name: 'Waiting on stars'})
      .click();
    await expect.element(misfit).toHaveFocus();
    (document.activeElement as HTMLElement | null)?.blur();
    await stars.getByRole('button', {name: '1 value doesn’t fit'}).click();
    await expect.element(misfit).toHaveFocus();
  },
  TEST_TIMEOUT_MS
);

test(
  'Run all with no errors runs every cell again, one no edit touched included',
  async () => {
    const counted = (name: string, increment: number) =>
      [
        `const counter = globalThis as typeof globalThis & {${name}?: number};`,
        `export const runs = (counter.${name} = (counter.${name} ?? 0) + ${increment});`
      ].join('\n');
    await renderRunnablePage(
      `${notebookWithCell('edited', counted('editedRuns', 1))}
\`\`\`ts {#unchanged}
${counted('unchangedRuns', 1)}
\`\`\`
`
    );
    await waitForExport('edited', 'runs', '1');
    await waitForExport('unchanged', 'runs', '1');
    await replaceSource('edited', counted('editedRuns', 2));

    await pressRunAll();

    await waitForExport('edited', 'runs', '3');
    await waitForExport('unchanged', 'runs', '2');
  },
  TEST_TIMEOUT_MS
);

test(
  'targeted execution runs only a pressed cell, its stale inputs and their readers',
  async () => {
    const counted = (name: string) =>
      [
        'const scope = globalThis as typeof globalThis & {bodies?: Record<string, number>};',
        'const bodies = (scope.bodies ??= {});',
        `export const runs = (bodies[${JSON.stringify(name)}] = (bodies[${JSON.stringify(name)}] ?? 0) + 1);`
      ].join('\n');
    const upper = (value: number) => `${counted('upper')}\nexport const value = ${value};`;
    await renderRunnablePage(`${notebookWithCell('upper', upper(1))}
\`\`\`ts {#middle}
import {value} from 'cell:upper';
${counted('middle')}
export const result = value * 2;
\`\`\`
\`\`\`ts {#apart}
${counted('apart')}
\`\`\`
`);
    for (const name of ['upper', 'middle', 'apart']) {
      await waitForExport(name, 'runs', '1');
    }
    await userEvent.click(page.getByRole('button', {name: 'Run cell apart', exact: true}));
    await waitForExport('apart', 'runs', '2');
    expect(readExport('upper', 'runs')).toBe('1');
    expect(readExport('middle', 'runs')).toBe('1');
    for (const name of ['upper', 'middle']) {
      await expect
        .element(page.getByRole('region', {name: `Output of cell ${name}`, exact: true}))
        .not.toHaveAccessibleDescription();
    }

    await replaceSource('upper', upper(7));
    await userEvent.click(page.getByRole('button', {name: 'Run cell middle', exact: true}));
    await waitForExport('middle', 'result', '14');
    await waitForExport('middle', 'runs', '2');
    expect(readExport('upper', 'runs')).toBe('2');
    expect(readExport('apart', 'runs')).toBe('2');

    await replaceSource('apart', `${counted('apart')}\nexport const changed = true;`);
    await userEvent.click(page.getByRole('button', {name: 'Run cell middle', exact: true}));
    await waitForExport('middle', 'runs', '3');
    expect(readExport('upper', 'runs')).toBe('2');
    expect(readExport('apart', 'runs')).toBe('2');
    expect(readExport('apart', 'changed')).toBeUndefined();
    await expect
      .element(page.getByRole('region', {name: 'Output of cell apart', exact: true}))
      .toHaveAccessibleDescription('This cell’s code changed since this output was made.');
    await userEvent.click(page.getByRole('button', {name: 'Run cell apart', exact: true}));
    await waitForExport('apart', 'runs', '3');
    await waitForExport('apart', 'changed', 'true');
  },
  TEST_TIMEOUT_MS
);

test(
  'data edits coalesce their readers and recover a reader held by a misfit value',
  async () => {
    const screen = await renderRunnablePage(dataReadersNotebook());
    await waitForExport('first-reader', 'value', '1');
    await waitForExport('second-reader', 'value', '2');
    for (const name of ['first-reader', 'second-reader', 'apart']) {
      await waitForExport(name, 'runs', '1');
    }
    const firstGrid = screen.getByRole('grid', {name: 'Data of cell first-data'});
    const secondGrid = screen.getByRole('grid', {name: 'Data of cell second-data'});
    await expect.element(firstGrid, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await expect.element(secondGrid, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();

    onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    try {
      await editDataAmount(firstGrid, '3');
      await editDataAmount(secondGrid, '4');
      vi.advanceTimersByTime(DATA_EDIT_PAUSE_MS);
    } finally {
      vi.useRealTimers();
    }
    await waitForExport('first-reader', 'value', '3');
    await waitForExport('second-reader', 'value', '4');
    await waitForExport('first-reader', 'runs', '2');
    await waitForExport('second-reader', 'runs', '2');
    expect(readExport('apart', 'runs')).toBe('1');

    await editDataAmount(firstGrid, 'heavy');
    await expect
      .element(readStatus('first-reader'), {timeout: LOAD_TIMEOUT_MS})
      .toHaveAttribute('title', 'Waiting on first-data');
    expect(readExport('first-reader', 'value')).toBe('3');
    expect(readExport('first-reader', 'runs')).toBe('2');
    expect(readExport('second-reader', 'runs')).toBe('2');
    expect(readExport('apart', 'runs')).toBe('1');

    await editDataAmount(firstGrid, '5');
    await waitForExport('first-reader', 'value', '5');
    await waitForExport('first-reader', 'runs', '3');
    await expect
      .element(readStatus('first-reader'))
      .not.toHaveAttribute('title', expect.stringContaining('Waiting on'));
    expect(readExport('second-reader', 'runs')).toBe('2');
    expect(readExport('apart', 'runs')).toBe('1');
  },
  TEST_TIMEOUT_MS
);

test(
  'repairing data resumes the held request with its newly edited non-data input',
  async () => {
    const upperSource = "import {rows} from 'cell:data';\nexport const factor = rows.length;";
    const screen = await renderRunnablePage(`---
typerion: 1
title: 'Held data'
summary: ''
---

\`\`\`csv {#data types="amount:number"}
name,amount
first,1
\`\`\`

\`\`\`ts {#upper}
${upperSource}
\`\`\`

\`\`\`ts {#reader}
import {factor} from 'cell:upper';
import {rows} from 'cell:data';
${SLIDER_SOURCE}
const scope = globalThis as typeof globalThis & {bodies?: Record<string, number>};
const bodies = (scope.bodies ??= {});
export const runs = (bodies['reader'] = (bodies['reader'] ?? 0) + 1);
export const value = rows.reduce((sum, row) => sum + row.amount, 0) * factor;
\`\`\`
`);
    await waitForExport('upper', 'factor', '1');
    await waitForExport('reader', 'value', '1');
    await waitForExport('reader', 'runs', '1');
    await nudgeAmount(2);
    await waitForExport('reader', 'seen', '7');
    const runsBeforeHold = readExport('reader', 'runs');
    const amount = screen.getByRole('slider', {name: 'Amount'}).element();
    const reader = screen.getByRole('article', {name: 'Cell reader'});
    const grid = screen.getByRole('grid', {name: 'Data of cell data'});
    await expect.element(grid, {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await editDataAmount(grid, 'heavy');
    await expect
      .element(readStatus('reader'), {timeout: LOAD_TIMEOUT_MS})
      .toHaveAttribute('title', 'Waiting on data');
    await expect.element(readStatus('upper')).toHaveAttribute('title', 'Waiting on data');
    expect(screen.getByRole('slider', {name: 'Amount'}).element()).toBe(amount);
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
    expect(readExport('reader', 'runs')).toBe(runsBeforeHold);
    expect(readExport('reader', 'value')).toBe('1');
    const speech = recordLiveSpeech();
    onTestFinished(speech.stop);
    await userEvent.click(page.getByRole('button', {name: 'Run cell reader', exact: true}));
    const refusal = reader.getByRole('note', {name: 'Run stopped for cell reader'});
    const reason = 'Fix the values that don’t fit in cell data first.';
    await expect.element(refusal).toHaveTextContent(reason);
    await expect.poll(() => speech.read()).toEqual([reason]);

    await replaceSource('upper', upperSource.replace('rows.length', 'rows.length * 2'));
    expect(readExport('upper', 'factor')).toBe('1');
    await editDataAmount(grid, '3');

    await waitForExport('reader', 'value', '6');
    await waitForExport('upper', 'factor', '2');
    await waitForExport('reader', 'runs', String(Number(runsBeforeHold) + 1));
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).toHaveValue('7');
    await expect.element(readStatus('reader')).not.toHaveAttribute('title', 'Waiting on data');
    await expect.element(refusal).not.toBeInTheDocument();
    expect(speech.read().filter(said => said === reason)).toEqual([reason]);
  },
  TEST_TIMEOUT_MS
);

test(
  'a refused data run retains its queued edit until a later accepted data run',
  async () => {
    const refused = createDeferred<void>();
    const screen = await renderObservedRunnablePage(dataReadersNotebook(), api => {
      if (api.check.kind === 'crashed' && api.check.message === DATA_CHECK_REFUSAL && !api.run.isPreparing) {
        refused.resolve();
      }
      return undefined;
    });
    await waitForExport('first-reader', 'value', '1');
    await waitForExport('second-reader', 'value', '2');
    await waitForExport('apart', 'runs', '1');
    const held = holdDataCheck('first-data', 'first,3');
    await queueDataEdit(screen.getByRole('grid', {name: 'Data of cell first-data'}), '3');
    expect((await held.answer).kind).toBe('checked');
    held.release({kind: 'crashed', message: DATA_CHECK_REFUSAL});
    await refused.promise;
    expect(readExport('first-reader', 'value')).toBe('1');
    expect(readExport('second-reader', 'value')).toBe('2');

    await editDataAmount(screen.getByRole('grid', {name: 'Data of cell second-data'}), '4');
    await waitForExport('first-reader', 'value', '3');
    await waitForExport('second-reader', 'value', '4');
    await waitForExport('first-reader', 'runs', '2');
    await waitForExport('second-reader', 'runs', '2');
    expect(readExport('apart', 'runs')).toBe('1');
  },
  TEST_TIMEOUT_MS
);

test(
  'pending data work follows a rename but never a removed cell name reused by a new owner',
  async () => {
    const phase = {current: 'warm' as 'warm' | 'removed'};
    const cancelled = createDeferred<void>();
    const screen = await renderObservedRunnablePage(dataReadersNotebook(), api => {
      if (
        phase.current === 'removed' &&
        api.check.kind === 'checked' &&
        api.check.errorCount === 0 &&
        !api.run.isPreparing
      ) {
        cancelled.resolve();
      }
      return undefined;
    });
    await waitForExport('first-reader', 'value', '1');
    await waitForExport('second-reader', 'value', '2');
    await waitForExport('apart', 'runs', '1');
    const renamed = holdDataCheck('first-data', 'first,3');
    await queueDataEdit(screen.getByRole('grid', {name: 'Data of cell first-data'}), '3');
    expect((await renamed.answer).kind).toBe('checked');
    await renameCell('first-data', 'renamed-data');
    renamed.release(undefined);
    await waitForExport('first-reader', 'value', '3');
    await waitForExport('first-reader', 'runs', '2');
    expect(readExport('second-reader', 'runs')).toBe('1');
    expect(readExport('apart', 'runs')).toBe('1');

    const removed = holdDataCheck('renamed-data', 'first,5');
    await queueDataEdit(screen.getByRole('grid', {name: 'Data of cell renamed-data'}), '5');
    expect((await removed.answer).kind).toBe('checked');
    await userEvent.click(page.getByRole('button', {name: 'Actions for cell renamed-data'}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Delete', exact: true}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Confirm delete', exact: true}));
    await expect.element(page.getByRole('article', {name: 'Cell renamed-data'})).not.toBeInTheDocument();
    await userEvent.click(page.getByRole('button', {name: 'Add a TypeScript cell'}));
    const added = page.getByRole('article', {name: /^Cell cell-/});
    await expect.element(added).toBeVisible();
    const addedName = added.element().getAttribute('aria-label')!.slice('Cell '.length);
    await replaceSource(
      addedName,
      "export const marker = 9;\nexport const rows = [{name: 'first', amount: 9}];"
    );
    await renameCell(addedName, 'renamed-data');
    for (let step = 0; step < REPLACEMENT_INPUT_MOVE_COUNT; step += 1) {
      await userEvent.click(page.getByRole('button', {name: 'Actions for cell renamed-data'}));
      await userEvent.click(page.getByRole('menuitem', {name: 'Move up', exact: true}));
    }
    phase.current = 'removed';
    removed.release(undefined);
    await cancelled.promise;
    expect(readExport('renamed-data', 'marker')).toBeUndefined();
    expect(readExport('first-reader', 'value')).toBe('3');
    expect(readExport('apart', 'runs')).toBe('1');

    await editDataAmount(screen.getByRole('grid', {name: 'Data of cell second-data'}), '4');
    await waitForExport('second-reader', 'value', '4');
    await waitForExport('second-reader', 'runs', '2');
    expect(readExport('renamed-data', 'marker')).toBeUndefined();
    expect(readExport('first-reader', 'runs')).toBe('2');
    expect(readExport('apart', 'runs')).toBe('1');
    const run = page.getByRole('button', {name: 'Run cell renamed-data', exact: true});
    (run.element() as HTMLElement).focus();
    await expect.element(run).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitForExport('renamed-data', 'marker', '9');
    await waitForExport('first-reader', 'value', '9');
    await waitForExport('first-reader', 'runs', '3');
    expect(readExport('apart', 'runs')).toBe('1');
  },
  TEST_TIMEOUT_MS
);

test(
  'a latest manual refusal remains visible while coalesced and later quiet data work runs',
  async () => {
    const screen = await renderRunnablePage(
      dataReadersNotebook() + '\n```ts {#broken}\nexport const bad = ;\n```\n'
    );
    await waitForExport('first-reader', 'value', '1');
    await waitForExport('second-reader', 'value', '2');
    await waitForExport('apart', 'runs', '1');
    const held = holdDataCheck('first-data', 'first,3');
    await queueDataEdit(screen.getByRole('grid', {name: 'Data of cell first-data'}), '3');
    expect((await held.answer).kind).toBe('checked');
    const speech = recordLiveSpeech();
    onTestFinished(speech.stop);
    await userEvent.click(page.getByRole('button', {name: 'Run cell broken', exact: true}));
    await queueDataEdit(screen.getByRole('grid', {name: 'Data of cell second-data'}), '4');
    held.release(undefined);

    await waitForExport('first-reader', 'value', '3');
    await waitForExport('second-reader', 'value', '4');
    await waitForExport('first-reader', 'runs', '2');
    await waitForExport('second-reader', 'runs', '2');
    const report = screen
      .getByRole('article', {name: 'Cell broken'})
      .getByRole('note', {name: 'Run stopped for cell broken'});
    const reason = 'Fix the type errors in cell broken first.';
    await expect.element(report).toHaveTextContent(reason);
    const inputChange = 'Cell second-reader. Input cell second-data changed since this output was made.';
    await expect.poll(() => speech.read()).toEqual([inputChange, reason]);
    expect(readExport('apart', 'runs')).toBe('1');

    await editDataAmount(screen.getByRole('grid', {name: 'Data of cell first-data'}), '5');
    await waitForExport('first-reader', 'value', '5');
    await waitForExport('first-reader', 'runs', '3');
    await expect.element(report).toHaveTextContent(reason);
    expect(speech.read()).toEqual([
      inputChange,
      reason,
      'Cell first-reader. Input cell first-data changed since this output was made.'
    ]);
    expect(readExport('second-reader', 'runs')).toBe('2');
    expect(readExport('apart', 'runs')).toBe('1');
  },
  TEST_TIMEOUT_MS
);

test(
  'deleting a pending manual target cancels that owner without running all or its reused name',
  async () => {
    const phase = {current: 'warm' as 'warm' | 'removed'};
    const cancelled = createDeferred<void>();
    const screen = await renderObservedRunnablePage(dataReadersNotebook(), api => {
      if (
        phase.current === 'removed' &&
        api.check.kind === 'checked' &&
        api.check.errorCount === 0 &&
        !api.run.isPreparing
      ) {
        cancelled.resolve();
      }
      return undefined;
    });
    await waitForExport('first-reader', 'value', '1');
    await waitForExport('second-reader', 'value', '2');
    await waitForExport('apart', 'runs', '1');
    const held = holdDataCheck('first-data', 'first,3');
    await queueDataEdit(screen.getByRole('grid', {name: 'Data of cell first-data'}), '3');
    expect((await held.answer).kind).toBe('checked');
    await userEvent.click(page.getByRole('button', {name: 'Run cell first-reader', exact: true}));
    await userEvent.click(page.getByRole('button', {name: 'Actions for cell first-reader'}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Delete', exact: true}));
    await userEvent.click(page.getByRole('menuitem', {name: 'Confirm delete', exact: true}));
    await expect.element(page.getByRole('article', {name: 'Cell first-reader'})).not.toBeInTheDocument();
    await userEvent.click(page.getByRole('button', {name: 'Add a TypeScript cell'}));
    const added = page.getByRole('article', {name: /^Cell cell-/});
    await expect.element(added).toBeVisible();
    const addedName = added.element().getAttribute('aria-label')!.slice('Cell '.length);
    await replaceSource(addedName, 'export const marker = 9;');
    await renameCell(addedName, 'first-reader');
    phase.current = 'removed';
    held.release(undefined);
    await cancelled.promise;

    expect(readExport('first-reader', 'marker')).toBeUndefined();
    expect(readExport('second-reader', 'runs')).toBe('1');
    expect(readExport('apart', 'runs')).toBe('1');
    await userEvent.click(page.getByRole('button', {name: 'Run cell first-reader', exact: true}));
    await waitForExport('first-reader', 'marker', '9');
    expect(readExport('second-reader', 'runs')).toBe('1');
    expect(readExport('apart', 'runs')).toBe('1');
  },
  TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

/** @sideEffect Defers one real check answer across an edit or admission refusal. */
function holdDataCheck(
  cellName: string,
  source: string
): {
  readonly answer: Promise<CheckAnswer>;
  readonly release: (answer: CheckAnswer | undefined) => void;
} {
  const answer = createDeferred<CheckAnswer>();
  const release = createDeferred<CheckAnswer | undefined>();
  const held: HeldCheck = {
    checkCanHold: notebook =>
      notebook.cells.some(cell => cell.name === cellName && cell.source.includes(source)),
    release: release.promise,
    onAnswer: answer.resolve
  };
  checkDelivery.current = held;
  onTestFinished(() => {
    if (checkDelivery.current === held) {
      checkDelivery.current = undefined;
    }
    release.resolve(undefined);
    vi.useRealTimers();
  });
  return {answer: answer.promise, release: release.resolve};
}

/** @sideEffect Advances the parent page's data pause while its real checker may remain deferred. */
async function queueDataEdit(grid: Locator, value: string): Promise<void> {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  try {
    await editDataAmount(grid, value);
    vi.advanceTimersByTime(DATA_EDIT_PAUSE_MS);
  } finally {
    vi.useRealTimers();
  }
}

function dataReadersNotebook(): string {
  const counted = (name: string) =>
    [
      'const scope = globalThis as typeof globalThis & {bodies?: Record<string, number>};',
      'const bodies = (scope.bodies ??= {});',
      `export const runs = (bodies[${JSON.stringify(name)}] = (bodies[${JSON.stringify(name)}] ?? 0) + 1);`
    ].join('\n');
  return `---
typerion: 1
title: 'Data readers'
summary: ''
---

\`\`\`csv {#first-data types="amount:number"}
name,amount
first,1
\`\`\`

\`\`\`csv {#second-data types="amount:number"}
name,amount
second,2
\`\`\`

\`\`\`ts {#first-reader}
import {rows} from 'cell:first-data';
${counted('first-reader')}
export const value = rows.reduce((sum, row) => sum + row.amount, 0);
\`\`\`

\`\`\`ts {#second-reader}
import {rows} from 'cell:second-data';
${counted('second-reader')}
export const value = rows.reduce((sum, row) => sum + row.amount, 0);
\`\`\`

\`\`\`ts {#apart}
${counted('apart')}
\`\`\`
`;
}

/** @sideEffect Renders a real runtime and observes its public draft readiness. */
function renderObservedRunnablePage(
  text: string,
  onDraft: NonNullable<NonNullable<EditorHost['slots']>['draftAction']>
): ReturnType<typeof render> {
  const memory = createMemoryHost({
    sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
    notebooks: {runnable: text}
  });
  const host: EditorHost = {...memory, slots: {draftAction: onDraft}};
  return render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <DraftPage id="runnable" />
    </AppProvider>
  );
}

/** @sideEffect Edits the amount field through its real grid editor. */
async function editDataAmount(grid: Locator, value: string): Promise<void> {
  const cell = grid.getByRole('row').nth(FIRST_DATA_ROW_INDEX).getByRole('gridcell').nth(AMOUNT_FIELD_INDEX);
  await userEvent.click(cell);
  await expect.element(cell).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await userEvent.fill(page.getByRole('textbox', {name: 'Value', exact: true}), value);
  // Return from the temporary growth row before another control takes focus and removes it.
  await userEvent.keyboard('{Enter}{ArrowUp}');
  await expect.element(cell).toHaveFocus();
}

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

/** What a live region says: its text, less the parts hidden from screen readers. */
function readHeardText(region: Element): string {
  return [...region.childNodes]
    .filter(node => !(node instanceof Element && node.getAttribute('aria-hidden') === 'true'))
    .map(node => node.textContent)
    .join('');
}

/** @sideEffect Waits for the real check of `source`. */
async function waitForCheckMeasurement(
  measurements: readonly CheckMeasurement[],
  source: string
): Promise<CheckMeasurement> {
  return vi.waitFor(
    () => {
      const measured = measurements.find(measurement => measurement.notebook.cells[0]?.source === source);
      if (measured === undefined) {
        throw new Error('The real checker has not answered this source yet.');
      }
      return measured;
    },
    {timeout: CHECK_RECOVERY_MS}
  );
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

/** Samples the shown presentation every frame from `change` until the destination has settled. */
async function sampleModeSwitch(
  change: () => Promise<void>,
  destination: 'read' | 'edit'
): Promise<SwitchFrame[]> {
  const frames: SwitchFrame[] = [];
  let isSampling = true;
  const sample = (): void => {
    if (!isSampling) {
      return;
    }
    frames.push(readSwitchFrame());
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  try {
    await change();
    await expect
      .poll(
        () => frames.at(-1)?.hasReader === (destination === 'read') && frames.at(-1)?.proseTop !== undefined,
        {
          timeout: LOAD_TIMEOUT_MS
        }
      )
      .toBe(true);
    const settledAt = frames.length + SETTLED_FRAMES;
    await expect.poll(() => frames.length).toBeGreaterThanOrEqual(settledAt);
  } finally {
    isSampling = false;
  }
  return frames;
}

function readSwitchFrame(): SwitchFrame {
  const isShown = (element: Element): boolean => element.closest('[inert]') === null;
  const prose = [...document.querySelectorAll('[data-draft-cells] p')].find(
    element => isShown(element) && element.textContent === OPENING_PROSE
  );
  return {
    hasCheckLine: [...document.querySelectorAll('[data-check-status-row]')].some(isShown),
    hasReader: [...document.querySelectorAll('[data-reader-section], [data-reader-id]')].some(isShown),
    proseTop: prose?.getBoundingClientRect().top,
    titleLeft: document.querySelector('h1')?.getBoundingClientRect().left
  };
}

/** Where an element's first line of text starts. */
function readTextLeft(element: Element): number {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: node =>
      (node.textContent ?? '').trim() === '' ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT
  });
  const text = walker.nextNode();
  if (text === null) {
    throw new Error('The element has no text to measure.');
  }
  const range = document.createRange();
  range.selectNodeContents(text);
  return range.getClientRects()[0]!.left;
}

function countMoves(tops: readonly (number | undefined)[]): number {
  const placed = tops.filter(top => top !== undefined);
  return placed.slice(1).filter((top, index) => Math.abs(top - placed[index]!) > 0.5).length;
}

function notebookWithCell(name: string, source: string): string {
  return `---\ntyperion: 1\ntitle: 'Reader state'\nsummary: ''\n---\n\n\`\`\`ts {#${name}}\n${source}\n\`\`\`\n`;
}

function readStatus(cellName: string): Locator {
  return page
    .getByRole('article', {name: `Cell ${cellName}`})
    .getByRole('status')
    .first();
}

function readExport(cellName: string, exportName: string): string | undefined {
  const cell = page.getByRole('article', {name: `Cell ${cellName}`}).element();
  return readInspectedValue(cell.querySelector('[role="group"][aria-label="Exports"]'), exportName);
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
