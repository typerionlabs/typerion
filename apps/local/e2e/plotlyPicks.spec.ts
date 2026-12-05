import type {Locator, Page} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';
import {PLOTLY_LOCK} from './plotly.fixture.ts';
import {expect, test} from './test.fixture.ts';

const RERUN_MS = 60_000;

const SCATTER = `from datetime import date
from typerion.view import chart
import plotly.graph_objects as go

figure = go.Figure([
    go.Scatter(x=[date(2025, 1, 1), date(2025, 1, 2)], y=[1, 2], mode='markers', name='first'),
    go.Scatter(x=[date(2025, 1, 3), date(2025, 1, 4)], y=[3, 4], mode='markers', name='second')
])
figure.update_layout(dragmode='lasso')
picked = chart(figure, pick='points', label='Days')
__all__ = ['picked']`;

const RANGE_CHARTS = [
  {
    name: 'histogram-python',
    language: 'python',
    source: `from typerion.view import chart
import plotly.graph_objects as go
picked = chart(go.Figure(go.Histogram(x=list(range(100)), xbins=dict(start=0, end=100, size=20))), pick='x', label='Range')
__all__ = ['picked']`,
    isDate: false
  },
  {
    name: 'histogram-r',
    language: 'r',
    source: `library(plotly)
#' @export
picked <- typerion::chart(plot_ly(x = 0:99, type = "histogram", xbins = list(start = 0, end = 100, size = 20)), pick = "x", label = "Range")`,
    isDate: false
  },
  {
    name: 'dates-python',
    language: 'python',
    source: `from typerion.view import chart
from datetime import date, timedelta
import plotly.graph_objects as go
picked = chart(go.Figure(go.Scatter(x=[date(2025, 1, 1) + timedelta(days=i) for i in range(100)], y=list(range(100)))), pick='x', label='Range')
__all__ = ['picked']`,
    isDate: true
  },
  {
    name: 'dates-r',
    language: 'r',
    source: `library(plotly)
#' @export
picked <- typerion::chart(plot_ly(x = as.Date("2025-01-01") + 0:99, y = 0:99, type = "scatter", mode = "lines"), pick = "x", label = "Range")`,
    isDate: true
  }
] as const;

const NOTEBOOK = `---
typerion: 1
title: Authored Plotly picks
---

\`\`\`python {#scatter}
${SCATTER}
\`\`\`

\`\`\`python {#scatter-reader}
from cell.scatter import picked
from typerion.view import table

days = picked.rows
value = ','.join(row['x'].isoformat() + ':' + str(row['y']) for row in days) or 'empty'
table([{'scatter result': value}])
\`\`\`

\`\`\`r {#pie}
library(plotly)
#' @export
picked <- typerion::chart(plot_ly(labels = c('North', 'South'), values = c(2L, 3L), type = 'pie', textinfo = 'label+value'), pick = 'points', label = 'Shares')
\`\`\`

\`\`\`r {#pie-reader}
picked <- cell.pie::picked
value <- if (nrow(picked$rows) == 0) paste('empty', typeof(picked$rows$Value)) else paste(picked$rows$Label, picked$rows$Value, collapse = ',')
typerion::table(data.frame(\`pie result\` = value, check.names = FALSE))
\`\`\`

\`\`\`python {#geo}
from typerion.view import chart
import plotly.graph_objects as go
figure = go.Figure(go.Scattergeo(lon=[-100, 10], lat=[40, 50], mode='markers', marker={'size': 16}))
figure.update_geos(visible=False)
picked = chart(figure, pick='point', label='Places')
__all__ = ['picked']
\`\`\`

\`\`\`python {#geo-reader}
from cell.geo import picked
from typerion.view import table
value = str(picked.x) + ':' + str(picked.row['Latitude']) if picked.is_picked else 'empty'
table([{'geo result': value}])
\`\`\`
\`\`\`python {#tree}
from typerion.view import chart
import plotly.graph_objects as go
picked = chart(go.Figure(go.Treemap(labels=['North', 'South'], parents=['', ''], values=[2, 3])), pick='point', label='Regions')
__all__ = ['picked']
\`\`\`

\`\`\`python {#tree-reader}
from cell.tree import picked
from typerion.view import table
value = picked.row['Label'] + ':' + str(picked.row['Value']) if picked.is_picked else 'empty'
table([{'tree result': value}])
\`\`\`

\`\`\`python {#trees}
from typerion.view import chart
import plotly.graph_objects as go
picked = chart(go.Figure(go.Treemap(labels=['North', 'South'], parents=['', ''], values=[2, 3])), pick='points', label='Regions')
__all__ = ['picked']
\`\`\`

\`\`\`python {#trees-reader}
from cell.trees import picked
from typerion.view import table
value = ','.join(row['Label'] + ':' + str(row['Value']) for row in picked.rows) or 'empty'
table([{'trees result': value}])
\`\`\`

${PLOTLY_LOCK}
`;

test.beforeEach(({page}) => {
  page.setDefaultTimeout(RERUN_MS);
});

test('Python Plotly color picks rerun native membership and clear', async ({page}) => {
  test.setTimeout(2 * LANGUAGE_LOAD_MS);
  await openNotebookText(
    page,
    'plotly-color.typerion.md',
    `---
typerion: 1
title: Plotly color
---

\`\`\`python {#groups}
from typerion.view import chart
import pandas as pd
import plotly.express as px
rows = [{'kind': 'A', 'x': 1, 'y': 3}, {'kind': 'B', 'x': 2, 'y': 7}]
picked = chart(px.scatter(pd.DataFrame(rows), x='x', y='y', color='kind', category_orders={'kind': ['B', 'A']}),
               pick='color', label='Kinds')
__all__ = ['picked']
\`\`\`

\`\`\`python {#reader}
from cell.groups import picked
from typerion.view import table
table([{'color result': str(picked.categories) + ':' + str(picked.contains(['A', 'B']))}])
\`\`\`

${PLOTLY_LOCK}`
  );
  await run(page, 'reader');
  const readout = result(page, 'color result');
  await expect(readout).toHaveText("['B', 'A']:[True, True]", {timeout: LANGUAGE_LOAD_MS});
  await page.locator('iframe[title="Figure of cell groups"]').scrollIntoViewIfNeeded();
  await expect(figure(page, 'groups').locator('.scatterlayer .point')).toHaveCount(2, {
    timeout: LANGUAGE_LOAD_MS
  });
  const kinds = page.getByRole('group', {name: 'Kinds', exact: true});
  await figure(page, 'groups').locator('.legendtoggle').first().click();
  await expect(kinds.getByRole('checkbox', {name: 'B', exact: true})).toBeChecked();
  await expect(readout).toHaveText("['B']:[False, True]", {timeout: RERUN_MS});
  await kinds.getByRole('checkbox', {name: 'B', exact: true}).click();
  await expect(readout).toHaveText("['B', 'A']:[True, True]", {timeout: RERUN_MS});
  await kinds.getByRole('checkbox', {name: 'B', exact: true}).click();
  await expect(readout).toHaveText("['B']:[False, True]", {timeout: RERUN_MS});
  await figure(page, 'groups').locator('[data-display]').focus();
  await page.keyboard.press('Escape');
  await expect(readout).toHaveText("['B', 'A']:[True, True]", {timeout: RERUN_MS});
});

test('a multi-trace lasso retains dates, queryable rows and fresh-body ownership', async ({page}) => {
  test.setTimeout(2 * LANGUAGE_LOAD_MS);
  await openNotebookText(page, 'plotly-picks.typerion.md', NOTEBOOK);

  await run(page, 'scatter');
  const scatter = figure(page, 'scatter');
  const points = scatter.locator('.scatterlayer .point');
  await expect(points).toHaveCount(4, {timeout: LANGUAGE_LOAD_MS});
  await run(page, 'scatter-reader');
  const scatterResult = result(page, 'scatter result');
  await expect(scatterResult).toHaveText('empty', {timeout: RERUN_MS});
  await pickMark(page, 'scatter', points.nth(2));
  await expect(scatterResult).toHaveText('2025-01-03:3', {timeout: RERUN_MS});
  await expectPickedTable(page);
  await scatter.locator('[data-display]').focus();
  await page.keyboard.press('Escape');
  await expect(scatterResult).toHaveText('empty', {timeout: RERUN_MS});

  await lassoScatter(page);
  await expect(scatterResult).toHaveText('2025-01-01:1,2025-01-02:2,2025-01-03:3,2025-01-04:4', {
    timeout: RERUN_MS
  });

  // The retained indices read the new body's rows, not a snapshot from the previous figure.
  const editor = page.locator('.cm-content[aria-label="Source of cell scatter"]');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(SCATTER.replaceAll('2025', '2026'));
  await run(page, 'scatter');
  await expect(scatterResult).toHaveText('2026-01-01:1,2026-01-02:2,2026-01-03:3,2026-01-04:4', {
    timeout: RERUN_MS
  });
  // Retire the graph during a real gesture, then release over the current graph.
  await scatter.locator('[data-display]').focus();
  await page.keyboard.press('Escape');
  await expect(scatterResult).toHaveText('empty', {timeout: RERUN_MS});
  await pickMark(page, 'scatter', points.nth(2));
  await expect(scatterResult).toHaveText('2026-01-03:3', {timeout: RERUN_MS});
  await page.locator('iframe[title="Figure of cell scatter"]').scrollIntoViewIfNeeded();
  const oldPlot = await scatter.locator('.js-plotly-plot').elementHandle();
  const first = await points.first().boundingBox();
  if (oldPlot === null || first === null) {
    throw new Error('The current scatter plot has no graph or first mark.');
  }
  await scatter.locator('[data-display]').focus();
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.keyboard.press('ControlOrMeta+Shift+Enter');
  await expect
    .poll(() => oldPlot.evaluate(element => element.isConnected), {timeout: LANGUAGE_LOAD_MS})
    .toBe(false);
  await expect(scatter.locator('.scatterlayer .point')).toHaveCount(4, {timeout: LANGUAGE_LOAD_MS});
  await expect(scatterResult).toHaveText('2026-01-03:3', {timeout: LANGUAGE_LOAD_MS});
  await page.mouse.up();
  await expect(scatterResult).toHaveText('2026-01-03:3', {timeout: RERUN_MS});
  await pickMark(page, 'scatter', points.first());
  await expect(scatterResult).toHaveText('2026-01-01:1,2026-01-03:3', {timeout: RERUN_MS});
});

test('R pie picks preserve input identities after slice sorting and clear to typed empty rows', async ({
  page
}) => {
  test.setTimeout(2 * LANGUAGE_LOAD_MS);
  await openNotebookText(page, 'plotly-picks.typerion.md', NOTEBOOK);

  await run(page, 'pie');
  const pie = figure(page, 'pie');
  await expect(pie.locator('.pielayer .slice path')).toHaveCount(2, {timeout: LANGUAGE_LOAD_MS});
  await run(page, 'pie-reader');
  const pieResult = result(page, 'pie result');
  await expect(pieResult).toHaveText('empty integer', {timeout: RERUN_MS});
  await pie.locator('[data-display]').focus();
  await page.keyboard.press('ArrowRight');
  const pieSaid = pie.locator('[data-hover-said]');
  await expect(pieSaid).toHaveText(/(?:North|South)/);
  const pieName = (await pieSaid.innerText()).includes('South') ? 'South' : 'North';
  await page.keyboard.press('Enter');
  await expect(pieResult).toHaveText(pieName === 'South' ? 'South 3' : 'North 2', {timeout: RERUN_MS});
  await page.keyboard.press('Escape');
  await expect(pieResult).toHaveText('empty integer', {timeout: RERUN_MS});
});

test('geographic points pick without external basemap assets', async ({page}) => {
  test.setTimeout(2 * LANGUAGE_LOAD_MS);
  await openNotebookText(page, 'plotly-picks.typerion.md', NOTEBOOK);

  await run(page, 'geo');
  const geo = figure(page, 'geo');
  await expect(geo.locator('.scattergeo .point')).toHaveCount(2, {timeout: LANGUAGE_LOAD_MS});
  await run(page, 'geo-reader');
  const geoResult = result(page, 'geo result');
  await expect(geoResult).toHaveText('empty', {timeout: RERUN_MS});
  await pickMark(page, 'geo', geo.locator('.scattergeo .point').first());
  await expect(geoResult).toHaveText('-100:40', {timeout: RERUN_MS});
  await geo.locator('[data-display]').focus();
  await page.keyboard.press('Escape');
  await expect(geoResult).toHaveText('empty', {timeout: RERUN_MS});
});

test('treemap regions support both one-row and multi-row picks', async ({page}) => {
  test.setTimeout(2 * LANGUAGE_LOAD_MS);
  await openNotebookText(page, 'plotly-picks.typerion.md', NOTEBOOK);

  await run(page, 'tree');
  const tree = figure(page, 'tree');
  await expect(tree.locator('.treemaplayer')).toContainText('North', {timeout: LANGUAGE_LOAD_MS});
  await expect(tree.locator('.treemaplayer')).toContainText('South');
  await run(page, 'tree-reader');
  const treeResult = result(page, 'tree result');
  await expect(treeResult).toHaveText('empty', {timeout: RERUN_MS});
  await tree.locator('[data-display]').focus();
  await page.keyboard.press('ArrowRight');
  const treeSaid = tree.locator('[data-hover-said]');
  await expect(treeSaid).toHaveText(/(?:North|South)/);
  const treeName = (await treeSaid.innerText()).includes('South') ? 'South' : 'North';
  await page.keyboard.press('Enter');
  await expect(treeResult).toHaveText(treeName === 'South' ? 'South:3' : 'North:2', {timeout: RERUN_MS});
  await page.keyboard.press('Escape');
  await expect(treeResult).toHaveText('empty', {timeout: RERUN_MS});

  await run(page, 'trees');
  const trees = figure(page, 'trees');
  await expect(trees.locator('.treemaplayer')).toContainText('North', {timeout: LANGUAGE_LOAD_MS});
  await expect(trees.locator('.treemaplayer')).toContainText('South');
  await run(page, 'trees-reader');
  const treesResult = result(page, 'trees result');
  await expect(treesResult).toHaveText('empty', {timeout: RERUN_MS});
  await trees.locator('[data-display]').focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(treesResult).toHaveText(/^(North:2|South:3)$/, {timeout: RERUN_MS});
  await trees.locator('[data-display]').focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(treesResult).toHaveText('North:2,South:3', {timeout: RERUN_MS});
  await page.keyboard.press('Escape');
  await expect(treesResult).toHaveText('empty', {timeout: RERUN_MS});
});

for (const chart of RANGE_CHARTS) {
  test(`${chart.name} range dragging updates its typed reader and clears with Escape`, async ({
    page,
    isMobile
  }) => {
    test.setTimeout(2 * LANGUAGE_LOAD_MS);
    await openNotebookText(
      page,
      'plotly-range.typerion.md',
      `---
typerion: 1
title: Plotly ranges
---

\`\`\`${chart.language} {#range}
${chart.source}
\`\`\`

\`\`\`${chart.language} {#reader}
${
  chart.language === 'python'
    ? `from cell.range import picked
from typerion.view import table
value = ','.join(str(end) for end in picked.range) if picked.is_picked else 'all'
table([{'range result': value}])`
    : `picked <- cell.range::picked
value <- if (picked$is_picked) paste(picked$range, collapse = ",") else "all"
typerion::table(data.frame(\`range result\` = value, check.names = FALSE))`
}
\`\`\`

${PLOTLY_LOCK}`
    );
    await run(page, 'reader');
    const frame = figure(page, 'range');
    await expect(frame.locator('.nsewdrag')).toBeVisible({timeout: LANGUAGE_LOAD_MS});
    const readout = result(page, 'range result');
    await expect(readout).toHaveText('all', {timeout: LANGUAGE_LOAD_MS});
    await dragRange(page, isMobile ? 'touch' : 'mouse');
    await expect(readout).not.toHaveText('all', {timeout: RERUN_MS});
    const ends = (await readout.innerText()).split(',');
    if (chart.isDate) {
      expect(ends).toHaveLength(2);
      expect(ends.every(end => /^2025-\d{2}-\d{2}$/.test(end))).toBe(true);
      expect(Date.parse(ends[1]!) - Date.parse(ends[0]!)).toBeGreaterThan(10 * 86_400_000);
    } else {
      const values = ends.map(Number);
      expect(values).toEqual([20, 60]);
    }
    await frame.locator('[data-display]').focus();
    await page.keyboard.press('Escape');
    await expect(readout).toHaveText('all', {timeout: RERUN_MS});
  });
}

async function run(page: Page, name: string): Promise<void> {
  await page.getByRole('button', {name: `Run cell ${name}`, exact: true}).click();
}

function figure(page: Page, name: string) {
  return page.frameLocator(`iframe[title="Figure of cell ${name}"]`);
}

function result(page: Page, name: string) {
  return page.getByRole('table').filter({hasText: name}).getByRole('cell');
}

/** @sideEffect Brushes the native drag layer with a mouse or a held phone touch. */
async function dragRange(page: Page, pointer: 'touch' | 'mouse'): Promise<void> {
  const layer = figure(page, 'range').locator('.nsewdrag');
  await layer.scrollIntoViewIfNeeded();
  const box = await layer.boundingBox();
  if (box === null) {
    throw new Error('The Plotly range has no drag layer.');
  }
  const start = {x: box.x + box.width * 0.25, y: box.y + box.height * 0.4};
  const end = {x: box.x + box.width * 0.55, y: box.y + box.height * 0.6};
  if (pointer === 'touch') {
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{...start, id: 0}]});
    await expect(figure(page, 'range').locator('[data-brushing]')).toBeAttached();
    for (let step = 1; step <= 8; step++) {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x: start.x + ((end.x - start.x) * step) / 8,
            y: start.y + ((end.y - start.y) * step) / 8,
            id: 0
          }
        ]
      });
    }
    await session.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await session.detach();
    return;
  }
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, {steps: 8});
  await page.mouse.up();
}

async function pickMark(page: Page, name: string, mark: Locator): Promise<void> {
  await page.locator(`iframe[title="Figure of cell ${name}"]`).evaluate(element => {
    element.scrollIntoView({block: 'center', behavior: 'instant'});
  });
  const drag = figure(page, name).locator('.nsewdrag, .layer.bg rect');
  const point = await mark.boundingBox();
  const area = await drag.boundingBox();
  if (point === null || area === null) {
    throw new Error('The Plotly mark or its drag surface has no bounds.');
  }
  await drag.click({
    position: {
      x: point.x + point.width / 2 - area.x,
      y: point.y + point.height / 2 - area.y
    }
  });
}

async function lassoScatter(page: Page): Promise<void> {
  const scatter = figure(page, 'scatter');
  // Plotly's own lasso reports points from both traces, in original row order.
  await page.locator('iframe[title="Figure of cell scatter"]').scrollIntoViewIfNeeded();
  await scatter.locator('.modebar-btn[data-attr="dragmode"][data-val="lasso"]').click();
  const area = await scatter.locator('.nsewdrag').boundingBox();
  if (area === null) {
    throw new Error('The scatter plot has no drag area.');
  }
  const at = (x: number, y: number) => [area.x + x * area.width, area.y + y * area.height] as const;
  await page.mouse.move(...at(0.02, 0.02));
  await page.mouse.down();
  for (const [x, y] of [
    [0.98, 0.02],
    [0.98, 0.98],
    [0.02, 0.98],
    [0.02, 0.02]
  ] as const) {
    await page.mouse.move(...at(x, y), {steps: 8});
  }
  await page.mouse.up();
}

async function expectPickedTable(page: Page): Promise<void> {
  await page.getByRole('button', {name: 'Show 1 picked', exact: true}).click();
  const table = page.getByRole('table').filter({hasText: 'second'});
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByRole('row').nth(1)).toContainText('2025-01-03');
  await page.getByRole('checkbox', {name: 'Picked only', exact: true}).focus();
  await page.keyboard.press('Space');
  await expect(table.getByRole('row')).toHaveCount(5);
  await page.getByRole('button', {name: 'Hide data', exact: true}).click();
}
