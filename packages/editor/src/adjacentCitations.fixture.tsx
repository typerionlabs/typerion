import {EditorView} from '@codemirror/view';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import {expect, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {NotebookView} from '#/NotebookView.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {prepareArticleText} from '#/readerPreparation.ts';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';

/*
 * Constants.
 */

/** How far outside a citation's box a near miss lands. */
const CITATION_MISS_PX = 4;

/** Two sources the notebook cites, listed in CRLF lines with the one cited first set second. */
export const CITED_SOURCE_KEY = 'orbit:2024/a';
export const CITED_SOURCE_ENTRY = String.raw`@article{orbit:2024/a, title = "The {outer} orbit" # { --- } # {revisited}, author = {Milo Reed and {Survey {Group}}}, note = {Keep \{escaped\} braces}, year = 2024}`;
export const SECOND_CITED_SOURCE_KEY = 'decoy';
export const SECOND_CITED_SOURCE_ENTRY = '@misc{decoy, title = {Not the cited entry}, year = 2020}';
export const CITATION_SOURCES = [
  '🌍 References follow.',
  SECOND_CITED_SOURCE_ENTRY,
  '',
  CITED_SOURCE_ENTRY,
  ''
].join('\r\n');

/*
 * Helpers.
 */

/**
 * Clicks just below the first of two adjacent citations with `modifiers` held, and expects the prose to
 * open for editing with its sources, address and history as they were.
 * @sideEffect Renders a notebook and clicks in it.
 */
export async function expectNearMissEditsProse(modifiers: readonly 'Shift'[]): Promise<void> {
  const {editor, sourceView, proseCell, paragraph, citations, onEdit} = await renderAdjacentCitations();
  const originalSource = sourceView.state.doc.toString();
  const originalUrl = location.href;
  const originalHistory = history.length;
  paragraph.scrollIntoView({block: 'center'});
  const point = computeCitationMiss(citations[0]!, paragraph, 'below');
  const target = document.elementFromPoint(point.x, point.y);
  if (!(target instanceof HTMLElement) || !proseCell.element().contains(target)) {
    throw new Error('The mouse near miss must land on the real prose cell.');
  }
  const box = target.getBoundingClientRect();

  await userEvent.click(target, {
    position: {x: point.x - box.left, y: point.y - box.top},
    modifiers: [...modifiers]
  });

  await expect.element(proseCell.getByRole('button', {name: /^Finish editing text of cell /})).toBeVisible();
  await expect.element(editor).not.toHaveFocus();
  expect(sourceView.state.selection.main.empty).toBe(true);
  expect(sourceView.state.doc.toString()).toBe(originalSource);
  expect(location.href).toBe(originalUrl);
  expect(history.length).toBe(originalHistory);
  expect(onEdit).not.toHaveBeenCalled();
}

/**
 * A notebook whose one paragraph cites two sources side by side, open beside its Sources editor.
 * @sideEffect Renders the notebook.
 */
export async function renderAdjacentCitations() {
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

/** A point just past `citation` and its paragraph, on `side`, which neither citation's box covers. */
export function computeCitationMiss(citation: Element, paragraph: HTMLElement, side: 'above' | 'below') {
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
