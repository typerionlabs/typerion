import '#/index.css';
import {EditorView} from '@codemirror/view';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {expectViewFrameText, renderRunnablePage} from '#/runtimePage.fixture.tsx';

/*
 * Constants.
 */

const LOAD_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 60_000;
const FAILED_VIEW_HEIGHT_PX = 600;

const SLIDER_SOURCE = [
  "import {slider} from 'typerion:input';",
  "export const amount = slider({label: 'Amount', min: 0, max: 10, step: 1, value: 5});",
  'export const seen = amount.get();'
].join('\n');

/*
 * Tests.
 */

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
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
    await expect.element(page.getByText('The notebook has type errors. Fix them to run it.')).toBeVisible();
    expect(readExport('renamed', 'seen')).toBe('7');
    await replaceSource('renamed', SLIDER_SOURCE);
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));

    await waitForExport('renamed', 'seen', '8');
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveValue('8');
    await nudgeAmount(1);
    await waitForExport('renamed', 'seen', '9');
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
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
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
    await expect
      .element(
        page
          .getByRole('article', {name: 'Cell renamed'})
          .getByText('Skipped because cell dep did not finish.')
      )
      .toBeVisible();

    await replaceSource('dep', 'export const offset = 0;');
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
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
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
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
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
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
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
    await expect.element(page.getByText('The notebook has type errors. Fix them to run it.')).toBeVisible();
    expect(previous.element()).toBe(oldFrame);
    await expectViewFrameText(previous, 'Retired raw document');

    await replaceSource(
      'renamed',
      `import {view} from 'typerion:view';\nconst document = view.ownerDocument;\ndocument.body.style.minHeight = '${FAILED_VIEW_HEIGHT_PX}px';\nthrow new Error('The replacement failed.');`
    );
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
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
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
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
    await userEvent.click(page.getByRole('button', {name: 'Run all', exact: true}));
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

/*
 * Helpers.
 */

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
