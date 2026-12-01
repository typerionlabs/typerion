import type {Cell} from '@typerionlabs/format';
import {computeNotebookText} from '@typerionlabs/format/notebook-text';
import {parseBibtex} from '@typerionlabs/format/references';
import type {PreparedTextTemplate} from '@typerionlabs/format/text-preparation';
import {computeTextMarkId} from '@typerionlabs/format/text-targets';
import {createRef} from 'react';
import {expect, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {NotebookArticle} from '#/NotebookArticle.tsx';
import {createRunStore} from '#/runStore.ts';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {renderTextTemplate} from '#/textRendering.ts';
import type {ArticleCell, ArticleProblems, ArticleText, ReaderRuntime} from '#/types/reader.ts';

/*
 * Constants.
 */

/** One source, whose licence shows once a citation reaches it. */
export const REFERENCE = '@misc{paper, title={A measured result}, licence={CC BY 4.0}}';

/*
 * Helpers.
 */

/**
 * Follows the second of two citations of one source with `activate`, then its way back, and expects
 * focus to land on that second citation with the page's address and history as they were.
 * @sideEffect Renders an article and moves focus through it.
 */
export async function expectCitationReturn(activate: (citation: Locator) => Promise<void>): Promise<void> {
  const cells = [
    entry('first', '## Opening\n\nFirst [@paper].'),
    entry('second', '## Findings\n\nSecond [@paper].')
  ];
  const prepared = await prepare(cells, REFERENCE);
  const screen = await render(
    <NotebookArticle
      cells={cells}
      {...prepared}
      runtime={idleRuntime()}
      listRef={createRef<HTMLOListElement>()}
    />
  );
  await expect.element(screen.getByRole('heading', {name: 'Findings'})).toBeVisible();
  const citations = screen.getByRole('link', {name: 'Source 1', exact: true});
  const citation = citations.nth(1);
  const originalUrl = location.href;
  const originalHistory = history.length;
  await activate(citation);
  const source = document.getElementById(
    computeTextMarkId('source', 1, prepared.text.notebook.marks.idPrefix)
  );
  await expect.poll(() => document.activeElement).toBe(source);
  expect(source?.textContent).toContain('CC BY 4.0');
  await userEvent.click(screen.getByRole('button', {name: 'Back to where the text cites source 1'}));
  await expect.element(citation).toHaveFocus();
  expect(location.href).toBe(originalUrl);
  expect(history.length).toBe(originalHistory);
}

/** A reader runtime whose store stays idle, for cases about presentation and admission, not execution. */
export function idleRuntime(): ReaderRuntime {
  return {
    runs: createRunStore(),
    sandboxOrigin: `http://article.localhost:${SANDBOX_PORT}`,
    runtimeKey: 0,
    runId: 0,
    onReachCell: vi.fn(),
    onRunCell: vi.fn(),
    onStopCell: vi.fn(),
    onControlChange: vi.fn(),
    onQueryTable: vi.fn(async () => undefined),
    onRedrawChart: vi.fn(async () => undefined),
    onInspectValue: vi.fn(async () => undefined),
    onPickRows: vi.fn<ReaderRuntime['onPickRows']>(() => 'refused'),
    onMatchRows: vi.fn<ReaderRuntime['onMatchRows']>(() => 'refused'),
    onRetry: vi.fn()
  };
}

/** A Markdown cell, or another language's, as an article lists it. */
export function entry(
  name: string,
  source: string,
  fields: Partial<Pick<Cell, 'read' | 'shell'>> & {readonly language?: 'md' | 'ts'} = {}
): ArticleCell {
  return {
    id: `stable-${name}`,
    cell: {
      name,
      source,
      language: 'md',
      ...fields
    }
  };
}

/** The cells' text and problems, as the page prepares them before an article draws. */
export async function prepare(
  cells: readonly ArticleCell[],
  references = ''
): Promise<{
  readonly text: ArticleText;
  readonly problems: ArticleProblems;
}> {
  const templates = new Map<string, PreparedTextTemplate>(
    await Promise.all(
      cells
        .filter(({cell}) => cell.language === 'md')
        .map(async ({id, cell}) => [id, await renderTextTemplate(cell.source)] as const)
    )
  );
  const notebook = computeNotebookText({
    cells: cells.flatMap(({id}) => {
      const template = templates.get(id);
      return template === undefined ? [] : [{id, anchorPrefix: id, ...template}];
    }),
    references: {source: references, parsed: parseBibtex(references)},
    idPrefix: 'article-test'
  });
  const problems = new Map(
    cells.map(({id, cell}) => [cell.name, notebook.cells.get(id)?.problems ?? []] as const)
  );
  return {text: {templates, notebook}, problems};
}
