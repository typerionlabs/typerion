import '#/index.css';
import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';

/*
 * Types.
 */

type PaintedBox = {readonly name: string; readonly box: DOMRect};

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: Figures
summary: ""
---

\`\`\`ts {#view}
import {view, caption} from 'typerion:view';
view.textContent = 'A view-written output';
caption('A caption');
\`\`\`

\`\`\`html {for=view}
<div data-view style="height:120px"></div>
\`\`\`

\`\`\`r {#lattice}
library(lattice)
print(xyplot(1:3 ~ 1:3, xlab = "X"))
\`\`\`

\`\`\`r {#ggplot}
library(ggplot2)
print(ggplot(data.frame(x = 1:3, y = 1:3), aes(x, y)) + geom_point() + labs(x = "X"))
\`\`\`

\`\`\`py {#matplotlib}
import matplotlib.pyplot as plt
figure, axes = plt.subplots()
axes.plot([1, 2, 3], [1, 2, 3])
axes.set_xlabel('X')
plt.show()
\`\`\`

\`\`\`ts {#vega}
import {chart} from 'typerion:view';
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{x: 1, y: 2}, {x: 2, y: 3}]},
  mark: 'point',
  encoding: {x: {field: 'x', type: 'quantitative', title: 'X'}, y: {field: 'y', type: 'quantitative'}}
});
\`\`\`
`;
const CELL_NAMES = ['view', 'lattice', 'ggplot', 'matplotlib', 'vega'];
const LOAD_TIMEOUT_MS = 60_000;
const SAMPLED_FRAMES = 5;
const MIN_PAINT_SIZE_PX = 1;
const SURFACES = 'iframe, img, svg, canvas, button, input, select, textarea';

/*
 * Tests.
 */

test(
  'finished views and figures have no intersecting output paint in Edit or Preview',
  async () => {
    await page.viewport(1309, 1000);
    const screen = await renderRunnablePage(NOTEBOOK);
    await expect
      .element(screen.getByText('A caption', {exact: true}), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    for (const name of CELL_NAMES.slice(1)) {
      await expect
        .poll(
          () =>
            screen.container
              .querySelector(`[data-display-cell="${name}"]`)
              ?.getAttribute('data-display-state'),
          {timeout: LOAD_TIMEOUT_MS}
        )
        .toBe('ready');
    }
    for (const mode of ['Edit', 'Preview']) {
      if (mode === 'Preview') {
        await userEvent.click(screen.getByRole('radio', {name: mode, exact: true}));
      }
      const intersections = new Set<string>();
      for (const frameIndex of Array.from({length: SAMPLED_FRAMES}, (_, index) => index)) {
        const next = createDeferred<void>();
        requestAnimationFrame(() => next.resolve());
        await next.promise;
        for (const name of CELL_NAMES) {
          const output = screen.getByRole('region', {name: `Output of cell ${name}`}).element();
          for (const pair of readIntersections(output)) {
            intersections.add(`${mode}:${frameIndex}:${name}:${pair}`);
          }
        }
      }
      expect([...intersections]).toEqual([]);
    }
  },
  LOAD_TIMEOUT_MS * 2
);

/*
 * Helpers.
 */

/** @sideEffect Reads the boxes of actual text and drawing surfaces, excluding their layout ancestors. */
function readIntersections(root: Element): readonly string[] {
  const surfaces = [...root.querySelectorAll(SURFACES)].filter(
    element => element.parentElement?.closest(SURFACES) === null
  );
  const boxes: PaintedBox[] = surfaces.filter(checkIsPainted).map(element => ({
    name: element.getAttribute('title') ?? element.textContent?.trim() ?? element.tagName,
    box: element.getBoundingClientRect()
  }));
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (const node of walkText(walker)) {
    const parent = node.parentElement;
    if (
      parent === null ||
      parent.closest(SURFACES) !== null ||
      !checkIsPainted(parent) ||
      node.textContent?.trim() === ''
    ) {
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const box of range.getClientRects()) {
      boxes.push({name: node.textContent?.trim() ?? '', box});
    }
  }
  return boxes.flatMap((first, index) =>
    boxes.slice(index + 1).flatMap(second => {
      const width = Math.min(first.box.right, second.box.right) - Math.max(first.box.left, second.box.left);
      const height = Math.min(first.box.bottom, second.box.bottom) - Math.max(first.box.top, second.box.top);
      return width > 0 && height > 0 ? [`${first.name} / ${second.name}`] : [];
    })
  );
}

/** @sideEffect Advances the text walker through the output. */
function* walkText(walker: TreeWalker): Generator<Node> {
  while (walker.nextNode() !== null) {
    yield walker.currentNode;
  }
}

/** @sideEffect Reads paint size and ancestor visibility, excluding clipped descriptions. */
function checkIsPainted(element: Element): boolean {
  const box = element.getBoundingClientRect();
  if (box.width <= MIN_PAINT_SIZE_PX || box.height <= MIN_PAINT_SIZE_PX) {
    return false;
  }
  for (
    const node = {current: element as Element | null};
    node.current !== null;
    node.current = node.current.parentElement
  ) {
    const style = getComputedStyle(node.current);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
  }
  return true;
}
