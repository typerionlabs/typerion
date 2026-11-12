import '#/index.css';
import {expect, test} from 'vitest';
import {cdp} from 'vitest/browser';

import {
  computeCitationMiss,
  CITED_SOURCE_ENTRY,
  CITED_SOURCE_KEY,
  expectNearMissEditsProse,
  renderAdjacentCitations,
  SECOND_CITED_SOURCE_ENTRY,
  SECOND_CITED_SOURCE_KEY
} from '#/adjacentCitations.fixture.tsx';

/*
 * Constants.
 */

const TEST_TIMEOUT_MS = 60_000;
const CITATION_FOCUS_TIMEOUT_MS = 2_000;

const ADJACENT_CITATION_CASES = [
  {name: 'Source 1', key: CITED_SOURCE_KEY, entry: CITED_SOURCE_ENTRY, side: 'above'},
  {name: 'Source 1', key: CITED_SOURCE_KEY, entry: CITED_SOURCE_ENTRY, side: 'below'},
  {name: 'Source 2', key: SECOND_CITED_SOURCE_KEY, entry: SECOND_CITED_SOURCE_ENTRY, side: 'above'},
  {name: 'Source 2', key: SECOND_CITED_SOURCE_KEY, entry: SECOND_CITED_SOURCE_ENTRY, side: 'below'}
] as const;

/*
 * Tests.
 */

test.each(ADJACENT_CITATION_CASES)(
  'inline citation touch just $side $name selects its own source beside the other citation without reflow during activation',
  async ({name, key, entry, side}) => {
    const {sources, editor, sourceView, proseCell, paragraph, citations, onEdit} =
      await renderAdjacentCitations();
    const originalSource = sourceView.state.doc.toString();
    const originalUrl = location.href;
    const originalHistory = history.length;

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

test.each([
  {pointer: 'coarse mouse', modifiers: []},
  {pointer: 'modified coarse mouse', modifiers: ['Shift']}
] as const)(
  'inline citation near misses from a $pointer keep the normal prose-edit action instead of navigating sources',
  async ({modifiers}) => {
    await expectNearMissEditsProse(modifiers);
  },
  TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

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
