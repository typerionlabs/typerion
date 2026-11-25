import type {FrameLocator, Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type NativeChart = {readonly name: string; readonly language: 'python' | 'r' | 'ts'; readonly source: string};

/*
 * Constants.
 */

const LOAD_MS = 240_000;
const DRAW_MS = 30_000;
const DRAG = {from: 0.62, to: 0.82};
const VIOLIN_MARK_MIN_HEIGHT = 80;
const VALUES_R = 'data.frame(v = (0:199 * 37) %% 100, g = rep(c("a", "b"), 100))';
const MATPLOTLIB = `import matplotlib.pyplot as plt
from typerion.view import chart
`;
const HISTOGRAMS = [
  {
    name: 'altair',
    language: 'python',
    source: `import altair as alt
from typerion.view import chart
rows = [{'v': (i * 37) % 100} for i in range(200)]
picked = chart(alt.Chart(alt.Data(values=rows)).mark_bar().encode(
    x=alt.X('v:Q', bin=True), y='count()',
), pick='x', label='Picked')`,
    step: 10,
    offset: 0
  },
  {
    name: 'matplotlib',
    language: 'python',
    source: `${MATPLOTLIB}
figure, axes = plt.subplots()
axes.hist([(i * 37) % 100 for i in range(200)], bins=10)
picked = chart(figure, pick='x', label='Picked', alt='Probe')`,
    step: 9.9,
    offset: 0
  },
  {
    name: 'ggplot',
    language: 'r',
    source: `library(ggplot2)
picked <- typerion::chart(ggplot(${VALUES_R}, aes(v)) + geom_histogram(bins = 10), pick = "x", label = "Picked", alt = "Probe")`,
    step: 11,
    offset: 5.5
  },
  {
    name: 'vega',
    language: 'ts',
    source: `import {chart} from 'typerion:view';
export const picked = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: Array.from({length: 200}, (_, i) => ({v: (i * 37) % 100}))},
  mark: 'bar', encoding: {x: {field: 'v', bin: true}, y: {aggregate: 'count'}}
}, {pick: 'x', label: 'Picked'});`,
    step: 10,
    offset: 0
  }
] as const;

const MULTIPLES: readonly NativeChart[] = [
  {
    name: 'matplotlib',
    language: 'python',
    source: `${MATPLOTLIB}
figure, axes = plt.subplots(1, 2, sharex=True, sharey=True)
for axis in axes:
    axis.plot(range(100), range(100))
picked = chart(figure, pick='x', label='Picked', alt='Probe')`
  },
  {
    name: 'ggplot',
    language: 'r',
    source: `library(ggplot2)
picked <- typerion::chart(ggplot(${VALUES_R}, aes(v, v)) + geom_point() + facet_wrap(~g), pick = "x", label = "Picked", alt = "Probe")`
  },
  {
    name: 'lattice',
    language: 'r',
    source: `picked <- typerion::chart(lattice::xyplot(v ~ v | g, ${VALUES_R}), pick = "x", label = "Picked", alt = "Probe")`
  },
  {
    name: 'vega',
    language: 'ts',
    source: `import {chart} from 'typerion:view';
export const picked = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: Array.from({length: 200}, (_, i) => ({v: (i * 37) % 100, g: i % 2 === 0 ? 'a' : 'b'}))},
  mark: 'point', encoding: {x: {field: 'v', type: 'quantitative'}, y: {field: 'v', type: 'quantitative'}, column: {field: 'g'}}
}, {pick: 'x', label: 'Picked'});`
  }
];

const CATEGORY_CHARTS: readonly NativeChart[] = [
  {
    name: 'altair',
    language: 'python',
    source: `import altair as alt
from typerion.view import chart
rows = [{'group': 'A', 'value': 3}, {'group': 'B', 'value': 5}]
picked = chart(alt.Chart(alt.Data(values=rows)).mark_bar().encode(
    x='group:N', y='value:Q',
), pick='x', label='Picked')`
  },
  {
    name: 'matplotlib',
    language: 'python',
    source: `${MATPLOTLIB}
figure, axes = plt.subplots()
axes.bar(['A', 'B'], [3, 5])
picked = chart(figure, pick='x', label='Picked')`
  },
  {
    name: 'ggplot',
    language: 'r',
    source: `library(ggplot2)
typerion::chart(ggplot(data.frame(group = c("A", "B"), value = c(3, 5)), aes(group, value)) + geom_col(), pick = "x", label = "Picked")`
  },
  {
    name: 'ggplot-box',
    language: 'r',
    source: `library(ggplot2)
typerion::chart(ggplot(data.frame(group = rep(c("A", "B"), each = 15), value = rep(1:15, 2)), aes(group, value)) + geom_boxplot(coef = Inf), pick = "x", label = "Picked")`
  },
  {
    name: 'lattice',
    language: 'r',
    source: `typerion::chart(lattice::barchart(value ~ group, data.frame(group = c("A", "B"), value = c(3, 5)), horizontal = FALSE), pick = "x", label = "Picked")`
  },
  {
    name: 'base',
    language: 'r',
    source: `typerion::chart(barplot(c(3, 5), names.arg = c("A", "B")), pick = "x", label = "Picked")`
  }
];

const NATIVE_POINTS = [
  {
    library: 'base',
    geometry: 'scatter',
    imports: '',
    kinds: ['point', 'points'],
    plot: 'plot(seq_along(data$Kind), data$Value, xlab = "Kind", ylab = "Value", pch = 16)'
  },
  {
    library: 'lattice',
    geometry: 'scatter',
    imports: '',
    kinds: ['point', 'points'],
    plot: 'lattice::xyplot(Value ~ seq_along(Kind), data = data, xlab = "Kind", ylab = "Value", pch = 16)'
  },
  {
    library: 'ggplot',
    geometry: 'scatter',
    imports: 'library(ggplot2)',
    kinds: ['point', 'points'],
    plot: 'ggplot(data, aes(Kind, Value)) + geom_point(size = 5)'
  },
  {
    library: 'ggplot',
    geometry: 'donut',
    imports: 'library(ggplot2)',
    kinds: ['point', 'points'],
    plot: 'ggplot(data, aes(2, Value, fill = Kind)) + geom_col() + coord_polar(theta = "y") + xlim(0.5, 2.5)'
  }
] as const;

/*
 * Tests.
 */

test('Altair xy brushing reruns a native reader with both axes', async ({page}) => {
  test.setTimeout(LOAD_MS);
  await openNotebookText(
    page,
    'altair-xy.typerion.md',
    `---\ntyperion: 1\ntitle: Altair xy\n---\n
\`\`\`python {#scatter}
import altair as alt
from typerion.view import chart
rows = [{'x': n, 'y': n} for n in [1, 5, 9]]
picked = chart(alt.Chart(alt.Data(values=rows)).mark_point(size=80).encode(
    x=alt.X('x:Q', scale=alt.Scale(domain=[0, 10])),
    y=alt.Y('y:Q', scale=alt.Scale(domain=[0, 10])),
).properties(width=300, height=180), pick='xy')
__all__ = ['picked']
\`\`\`

\`\`\`python {#reader}
from cell.scatter import picked
from typerion.view import table
table([{'count': sum(picked.contains([1, 5, 9], [1, 5, 9]))}])
\`\`\`
`
  );
  await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
  const frame = page.frameLocator('iframe[title="Figure of cell scatter"]');
  const surface = frame.locator('[data-display]');
  await expect(surface).toHaveAttribute('data-picking', '', {timeout: LOAD_MS});
  const count = page.getByRole('table').filter({hasText: 'count'}).getByRole('cell');
  await expect(count).toHaveText('3', {timeout: LOAD_MS});
  await surface.scrollIntoViewIfNeeded();
  const mark = await frame.locator('.mark-symbol.role-mark path').nth(1).boundingBox();
  if (mark === null) {
    throw new Error('The middle scatter mark has no bounds.');
  }
  const x = mark.x + mark.width / 2;
  const y = mark.y + mark.height / 2;
  const inset = 8;
  await page.mouse.move(x - inset, y - inset);
  await page.mouse.down();
  await page.mouse.move(x + inset, y + inset, {steps: 8});
  await page.mouse.up();
  await expect(count).toHaveText('1', {timeout: DRAW_MS});
  await surface.focus();
  await page.keyboard.press('Escape');
  await expect(count).toHaveText('3', {timeout: DRAW_MS});
});

test('Altair color legend picks rerun a native reader and clear', async ({page}) => {
  test.setTimeout(LOAD_MS);
  await openNotebookText(
    page,
    'altair-color.typerion.md',
    `---\ntyperion: 1\ntitle: Altair color\n---\n
\`\`\`python {#groups}
import altair as alt
from typerion.view import chart
rows = [{'kind': 'A', 'value': 3}, {'kind': 'B', 'value': 7}]
picked = chart(alt.Chart(alt.Data(values=rows)).mark_bar().encode(
    x='kind:N', y='value:Q', color=alt.Color('kind:N', sort=['B', 'A']),
).properties(width=300, height=180), pick='color', label='Picked')
__all__ = ['picked']
\`\`\`

\`\`\`python {#reader}
from cell.groups import picked
from typerion.view import table
table([{'total': (3 if picked.contains('A') else 0) + (7 if picked.contains('B') else 0)}])
\`\`\`
`
  );
  await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
  const frame = page.frameLocator('iframe[title="Figure of cell groups"]');
  const surface = frame.locator('[data-display]');
  await expect(surface).toHaveAttribute('data-picking', '', {timeout: LOAD_MS});
  const total = page.getByRole('table').filter({hasText: 'total'}).getByRole('cell');
  await expect(total).toHaveText('10', {timeout: LOAD_MS});
  await surface.scrollIntoViewIfNeeded();
  const symbol = frame.locator('.role-legend-symbol > *').first();
  await expect(symbol).toBeVisible();
  const box = await symbol.boundingBox();
  if (box === null) {
    throw new Error('The first Altair legend symbol has no bounds.');
  }
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const checked = page
    .getByRole('group', {name: 'Picked', exact: true})
    .getByRole('checkbox', {checked: true});
  await expect(checked).toHaveCount(1);
  await expect(checked).toHaveAccessibleName('B');
  await expect(total).toHaveText('7', {timeout: DRAW_MS});
  await surface.focus();
  await page.keyboard.press('Escape');
  await expect(checked).toHaveCount(0);
  await expect(total).toHaveText('10', {timeout: DRAW_MS});
});

test('Altair y categories pick horizontal bars and clear', async ({page}) => {
  test.setTimeout(LOAD_MS);
  const frame = await runChart(page, {
    name: 'altair-y',
    language: 'python',
    source: `import altair as alt
from typerion.view import chart
rows = [{'kind': 'A', 'value': 3}, {'kind': 'B', 'value': 7}]
picked = chart(alt.Chart(alt.Data(values=rows)).mark_bar().encode(
    x='value:Q', y=alt.Y('kind:N', sort=['B', 'A']),
), pick='y', label='Picked')`
  });
  const checked = page
    .getByRole('group', {name: 'Picked', exact: true})
    .getByRole('checkbox', {checked: true});
  const marks = frame.locator('.mark-rect.role-mark path');
  await marks.first().click();
  await expect(checked).toHaveCount(1);
  await expect(checked).toHaveAccessibleName('A');
  await marks.last().click({modifiers: ['Shift']});
  await expect(checked).toHaveCount(2);
  await frame.locator('[data-display]').focus();
  await page.keyboard.press('Escape');
  await expect(checked).toHaveCount(0);
});

for (const chart of NATIVE_POINTS) {
  for (const pick of chart.kinds) {
    test(`${chart.library} ${chart.geometry} ${pick} picks rerun a native reader and clear`, async ({
      page
    }, info) => {
      test.setTimeout(LOAD_MS);
      const reader = pick === 'point' ? 'if (picked$is_picked) picked$row$Value else 0' : 'nrow(picked$rows)';
      await openNotebookText(
        page,
        'native-points.typerion.md',
        `---\ntyperion: 1\ntitle: Native points\n---\n
\`\`\`r {#marks}
${chart.imports}
data <- data.frame(Kind = c("A", "B", "C"), Value = c(3, 7, 5))
#' @export
picked <- typerion::chart(${chart.plot}, pick = "${pick}", label = "Picked")
\`\`\`

\`\`\`r {#reader}
picked <- cell.marks::picked
typerion::table(data.frame(value = ${reader}))
\`\`\`
`
      );
      await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
      const surface = page.frameLocator('iframe[title="Figure of cell marks"]').locator('[data-display]');
      await expect(surface).toHaveAttribute('data-point-picking', '', {timeout: LOAD_MS});
      const value = page.getByRole('table').filter({hasText: 'value'}).getByRole('cell');
      await expect(value).toHaveText('0', {timeout: LOAD_MS});
      await surface.focus();
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(value).toHaveText(pick === 'point' ? '7' : '1', {timeout: DRAW_MS});
      if (pick === 'points') {
        await surface.focus();
        await page.keyboard.press('Home');
        await page.keyboard.press('Enter');
        await expect(value).toHaveText('2', {timeout: DRAW_MS});
        await surface.focus();
        await page.keyboard.press('Escape');
        await expect(value).toHaveText('0', {timeout: DRAW_MS});
        return;
      }
      const ring = await surface.locator('[data-point-ring]:not([hidden])').boundingBox();
      const box = await surface.boundingBox();
      if (ring === null || box === null) {
        throw new Error('The picked native mark has no visible ring.');
      }
      const position = {x: ring.x + ring.width / 2 - box.x, y: ring.y + ring.height / 2 - box.y};
      if (info.project.use.hasTouch === true) {
        await surface.tap({position});
      } else {
        await surface.click({position});
      }
      await expect(value).toHaveText('0', {timeout: DRAW_MS});
      if (info.project.use.hasTouch === true) {
        await surface.tap({position});
      } else {
        await surface.click({position});
      }
      await expect(value).toHaveText('7', {timeout: DRAW_MS});
      await surface.focus();
      await page.keyboard.press('Escape');
      await expect(value).toHaveText('0', {timeout: DRAW_MS});
    });
  }
}

test('ggplot violin colors pick marks, legend entries and crossed groups', async ({page}) => {
  test.setTimeout(LOAD_MS);
  const frame = await runChart(page, {
    name: 'violin',
    language: 'r',
    source: `library(ggplot2)
data <- data.frame(Kind = rep(c("clear", "cloudy"), each = 15), Value = rep(1:15, 2))
plot <- ggplot(data, aes(Kind, Value, fill = Kind)) + geom_violin() +
  scale_fill_manual(values = c(clear = "red", cloudy = "blue"), name = "Weather")
picked <- typerion::chart(plot, pick = "color", label = "Kinds")`
  });
  const checked = page
    .getByRole('group', {name: 'Kinds', exact: true})
    .getByRole('checkbox', {checked: true});
  const paths = frame.locator('svg path');
  const [clear, cloudy] = await paths.evaluateAll(
    (elements, height) =>
      ['rgb(255, 0, 0)', 'rgb(0, 0, 255)'].map(color =>
        elements.findIndex(
          element =>
            getComputedStyle(element).fill === color && element.getBoundingClientRect().height > height
        )
      ),
    VIOLIN_MARK_MIN_HEIGHT
  );
  if (clear === undefined || cloudy === undefined || clear < 0 || cloudy < 0) {
    throw new Error('The two native violin fills did not draw.');
  }
  await paths.nth(clear).click();
  await expect(checked).toHaveCount(1);
  await expect(checked).toHaveAccessibleName('clear');
  await frame.getByText('cloudy', {exact: true}).last().click();
  await expect(checked).toHaveCount(1);
  await expect(checked).toHaveAccessibleName('cloudy');
  await frame
    .getByText('clear', {exact: true})
    .last()
    .click({modifiers: ['Shift']});
  await expect(checked).toHaveCount(2);
  const surface = frame.locator('[data-display]');
  await surface.focus();
  await page.keyboard.press('Escape');
  await expect(checked).toHaveCount(0);
  await surface.scrollIntoViewIfNeeded();
  const first = await paths.nth(clear).boundingBox();
  const last = await paths.nth(cloudy).boundingBox();
  if (first === null || last === null) {
    throw new Error('The native violins have no bounds.');
  }
  const y = first.y + first.height / 2;
  await page.mouse.move(first.x + first.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width / 2, y, {steps: 8});
  await page.mouse.up();
  await expect(checked).toHaveCount(2);
});

test('Matplotlib point picks expose categorical rows to a native reader and clear', async ({page}) => {
  test.setTimeout(LOAD_MS);
  await openNotebookText(
    page,
    'matplotlib-point.typerion.md',
    `---\ntyperion: 1\ntitle: Matplotlib point\n---\n
\`\`\`python {#months}
${MATPLOTLIB}
figure, axes = plt.subplots()
axes.bar(['Jan', 'Feb', 'Mar'], [3, 7, 5])
axes.set_xlabel('Month')
axes.set_ylabel('Rain')
picked = chart(figure, pick='point')
__all__ = ['picked']
\`\`\`

\`\`\`python {#reader}
from cell.months import picked
from typerion.view import table
row = picked.row
value = str(picked.x) + ':' + str(row['Rain']) if row is not None else 'empty'
table([{'point result': value}])
\`\`\`
`
  );
  await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
  const value = page.getByRole('table').filter({hasText: 'point result'}).getByRole('cell');
  await expect(value).toHaveText('empty', {timeout: LOAD_MS});
  await page.locator('iframe[title="Figure of cell months"]').scrollIntoViewIfNeeded();
  const surface = page.frameLocator('iframe[title="Figure of cell months"]').locator('[data-display]');
  await expect(surface).toHaveAttribute('data-point-picking', '', {timeout: LOAD_MS});
  await surface.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(value).toHaveText('Feb:7.0', {timeout: DRAW_MS});
  await surface.focus();
  await page.keyboard.press('Escape');
  await expect(value).toHaveText('empty', {timeout: DRAW_MS});
});

test('Matplotlib scatter color picks rerun a native reader and clear', async ({page}) => {
  test.setTimeout(LOAD_MS);
  await openNotebookText(
    page,
    'matplotlib-color.typerion.md',
    `---\ntyperion: 1\ntitle: Matplotlib color\n---\n
\`\`\`python {#groups}
${MATPLOTLIB}
figure, axes = plt.subplots()
axes.scatter([1, 2], [3, 4], label='A')
axes.scatter([1, 2], [5, 6], label='B')
handles, labels = axes.get_legend_handles_labels()
axes.legend(handles[::-1], labels[::-1], title='Kind')
picked = chart(figure, pick='color', label='Picked')
__all__ = ['picked']
\`\`\`

\`\`\`python {#reader}
from cell.groups import picked
from typerion.view import table
table([{'total': (3 if picked.contains('A') else 0) + (7 if picked.contains('B') else 0)}])
\`\`\`
`
  );
  await page.getByRole('button', {name: 'Run cell reader', exact: true}).click();
  const total = page.getByRole('table').filter({hasText: 'total'}).getByRole('cell');
  await expect(total).toHaveText('10', {timeout: LOAD_MS});
  await page.locator('iframe[title="Figure of cell groups"]').scrollIntoViewIfNeeded();
  const frame = page.frameLocator('iframe[title="Figure of cell groups"]');
  await frame.getByText('B', {exact: true}).click();
  await expect(total).toHaveText('7', {timeout: DRAW_MS});
  await frame.locator('[data-display]').focus();
  await page.keyboard.press('Escape');
  await expect(total).toHaveText('10', {timeout: DRAW_MS});
});

test('Matplotlib legend entries replace, add and clear the native series pick', async ({page}) => {
  test.setTimeout(LOAD_MS);
  const frame = await runChart(page, {
    name: 'legend',
    language: 'python',
    source: `${MATPLOTLIB}
figure, axes = plt.subplots()
axes.plot([1, 2], [3, 4], label='A')
axes.plot([1, 2], [5, 6], label='B')
handles, labels = axes.get_legend_handles_labels()
axes.legend(handles[::-1], labels[::-1], title='Weather')
picked = chart(figure, pick='color', label='Picked')`
  });
  await expect(
    page.getByRole('article', {name: 'Cell legend', exact: true}).getByRole('list', {name: 'Type errors'})
  ).toHaveCount(0);
  const checked = page
    .getByRole('group', {name: 'Picked', exact: true})
    .getByRole('checkbox', {checked: true});
  await frame.getByText('B', {exact: true}).click();
  await expect(checked).toHaveCount(1);
  await expect(checked).toHaveAccessibleName('B');
  await frame.getByText('A', {exact: true}).click({modifiers: ['Shift']});
  await expect(checked).toHaveCount(2);
  await frame.locator('[data-display]').focus();
  await page.keyboard.press('Escape');
  await expect(checked).toHaveCount(0);
});

test('a histogram drag takes whole native bins', async ({page}) => {
  test.setTimeout(3 * LOAD_MS);
  for (const chart of HISTOGRAMS) {
    const frame = await runChart(page, chart);
    const [low, high] = await dragAndRead(page, chart.name, frame);
    expect(checkIsEdge(low, chart.step, chart.offset), `${chart.name}: ${low}`).toBe(true);
    expect(checkIsEdge(high, chart.step, chart.offset), `${chart.name}: ${high}`).toBe(true);
  }
});

test('a drag in the second panel picks the shared axis in every panel', async ({page}) => {
  test.setTimeout(3 * LOAD_MS);
  for (const chart of MULTIPLES) {
    const frame = await runChart(page, chart);
    const [low, high] = await dragAndRead(page, chart.name, frame);
    expect(low, chart.name).toBeGreaterThan(0);
    expect(low, chart.name).toBeLessThan(45);
    expect(high, chart.name).toBeLessThan(100);
    await expect(frame.locator('[data-pick-box]'), chart.name).toHaveCount(2);
  }
});

test('zoomed Matplotlib picks use fresh axes and stay drawn through redraws', async ({page}) => {
  test.setTimeout(LOAD_MS);
  const name = 'zoom';
  const frame = await runChart(page, {
    name,
    language: 'python',
    source: `${MATPLOTLIB}
figure, axes = plt.subplots()
axes.plot(range(100), range(100))
picked = chart(figure, pick='x', label='Picked', alt='Zoom', zoom=True)`
  });
  const [low, high] = await dragAndRead(page, name, frame);
  const chart = frame.locator('[data-display]');
  const readTicks = async () => (await frame.locator('svg g[id^="xtick"] text').allTextContents()).join(' ');
  for (const key of ['+', '+']) {
    const before = await readTicks();
    await chart.focus();
    await page.keyboard.press(key);
    await expect.poll(readTicks, {timeout: DRAW_MS}).not.toBe(before);
    await expect(frame.locator('[data-pick-box]')).toHaveCount(1);
  }
  const [narrowLow, narrowHigh] = await dragAndRead(page, name, frame);
  expect(narrowHigh - narrowLow).toBeLessThan((high - low) * 0.8);
});

test('Matplotlib, base R and lattice bind keyboard range picks to native values', async ({page}) => {
  test.setTimeout(3 * LOAD_MS);
  const charts: readonly NativeChart[] = [
    {
      name: 'matplotlib',
      language: 'python',
      source: `${MATPLOTLIB}
figure, axes = plt.subplots()
axes.plot(range(100), range(100))
picked = chart(figure, pick='x', label='Picked')
ends = picked.range
__all__ = ['ends']`
    },
    {
      name: 'base',
      language: 'r',
      source: `picked <- typerion::chart(plot(0:99, 0:99, xlab = "Distance", ylab = "Height"), pick = "x", label = "Picked")
#' @export
ends <- picked$range`
    },
    {
      name: 'lattice',
      language: 'r',
      source: `picked <- typerion::chart(lattice::xyplot(0:99 ~ 0:99, xlab = "Distance", ylab = "Height"), pick = "x", label = "Picked")
#' @export
ends <- picked$range`
    }
  ];
  for (const chart of charts) {
    const frame = await runChart(page, chart);
    const group = page.getByRole('group', {name: 'Picked', exact: true});
    const minimum = group.getByRole('slider').first();
    await minimum.focus();
    await minimum.press('ArrowRight');
    const section = page.getByRole('article', {name: `Cell ${chart.name}`, exact: true});
    await expect(section.getByRole('group', {name: 'Exports'})).toContainText('[0.1, 99]', {
      timeout: DRAW_MS
    });
    await expect(frame.locator('[data-pick-box]')).toHaveCount(1);
  }
});

for (const chart of CATEGORY_CHARTS) {
  test(`${chart.name} category clicks replace, add and clear the same pick`, async ({page}) => {
    test.setTimeout(LOAD_MS);
    const frame = await runChart(page, chart);
    const surface = frame.locator('[data-display]');
    await surface.scrollIntoViewIfNeeded();
    const box = await surface.boundingBox();
    if (box === null) {
      throw new Error('The categorical chart has no bounds.');
    }
    const group = page.getByRole('group', {name: 'Picked', exact: true});
    const checked = group.getByRole('checkbox', {checked: true});
    await surface.click({position: {x: box.width * 0.3, y: box.height * 0.5}});
    await expect(checked).toHaveCount(1);
    await expect(checked).toHaveAccessibleName('A');
    await surface.click({position: {x: box.width * 0.7, y: box.height * 0.5}, modifiers: ['Shift']});
    await expect(checked).toHaveCount(2);
    await surface.focus();
    await page.keyboard.press('Escape');
    await expect(checked).toHaveCount(0);
  });
}

test('base R range dragging reads its native axis', async ({page}) => {
  test.setTimeout(LOAD_MS);
  const frame = await runChart(page, {
    name: 'base',
    language: 'r',
    source: 'typerion::chart(plot(0:99, 0:99), pick = "x", label = "Picked")'
  });
  const [low, high] = await dragAndRead(page, 'base', frame);
  expect(low).toBeGreaterThan(50);
  expect(high).toBeLessThan(99);
  expect(high - low).toBeGreaterThan(10);
});

for (const shape of ['box', 'violin'] as const) {
  test(`Vega ${shape} clicks and drags pick their categories`, async ({page}) => {
    const mark =
      shape === 'box'
        ? `mark: {type: 'boxplot', extent: 'min-max'},
         encoding: {x: {field: 'group', type: 'nominal'}, y: {field: 'value', type: 'quantitative'}}`
        : `width: 100,
         transform: [{density: 'value', groupby: ['group'], as: ['value', 'density']}],
         mark: {type: 'area', orient: 'horizontal'},
         encoding: {
           x: {field: 'density', type: 'quantitative', stack: 'center', impute: null, axis: null},
           y: {field: 'value', type: 'quantitative'},
           color: {field: 'group', type: 'nominal'},
           column: {field: 'group', type: 'nominal'}
         }`;
    const frame = await runChart(page, {
      name: 'vega',
      language: 'ts',
      source: `import {chart} from 'typerion:view';
chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: Array.from({length: 30}, (_, i) => ({group: i < 15 ? 'A' : 'B', value: i % 15}))},
  ${mark}
}, {pick: '${shape === 'box' ? 'x' : 'color'}', label: 'Picked'});`
    });
    const surface = frame.locator('[data-display]');
    const marks = frame.locator(shape === 'box' ? '.mark-rect.role-mark path' : '.mark-area.role-mark path');
    const target = marks.first();
    const bounds = await target.boundingBox();
    if (bounds === null) {
      throw new Error(`The ${shape} has no bounds.`);
    }
    // A box's median is a separate mark over its middle.
    await target.click({position: {x: bounds.width / 2, y: bounds.height / 4}});
    const checked = page
      .getByRole('group', {name: 'Picked', exact: true})
      .getByRole('checkbox', {checked: true});
    await expect(checked).toHaveCount(1);
    await expect(checked).toHaveAccessibleName('A');
    await surface.focus();
    await page.keyboard.press('Escape');
    await expect(checked).toHaveCount(0);
    const box = await target.boundingBox();
    const last = await marks.last().boundingBox();
    if (box === null || last === null) {
      throw new Error(`The ${shape} marks have no bounds.`);
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2, {steps: 8});
    await page.mouse.up();
    await expect(checked).toHaveCount(2);
  });
}

/*
 * Helpers.
 */

/** @sideEffect Opens and runs a native notebook through the local app. */
async function runChart(page: Page, chart: NativeChart): Promise<FrameLocator> {
  const notebook = `---\ntyperion: 1\ntitle: Native picks\n---\n\n\`\`\`${chart.language} {#${chart.name}}\n${chart.source}\n\`\`\`\n`;
  await openNotebookText(page, 'native-picks.typerion.md', notebook);
  await page.getByRole('button', {name: `Run cell ${chart.name}`, exact: true}).click();
  const frame = page.frameLocator(`iframe[title="Figure of cell ${chart.name}"]`);
  await expect(frame.locator('[data-display]')).toHaveAttribute('data-picking', '', {timeout: LOAD_MS});
  return frame;
}

/** @sideEffect Drags inside the second panel and reads the broker's announced range. */
async function dragAndRead(
  page: Page,
  name: string,
  frame: FrameLocator
): Promise<readonly [number, number]> {
  const chart = frame.locator('[data-display]');
  const status = page
    .getByRole('article', {name: `Cell ${name}`, exact: true})
    .getByRole('status')
    .filter({hasText: 'Picked'});
  const previous = await status.allTextContents();
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  if (box === null) {
    throw new Error(`The chart of cell ${name} has no box.`);
  }
  const middle = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * DRAG.from, middle);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * DRAG.to, middle + 4, {steps: 8});
  await page.mouse.up();
  if (previous.length > 0) {
    await expect(status).not.toHaveText(previous[0]!);
  }
  await expect(status).toHaveText(/Picked Picked: [-\d.]+ to [-\d.]+/);
  const match = /: ([-\d.]+) to ([-\d.]+)/.exec(await status.innerText());
  if (match === null) {
    throw new Error('The chart did not announce a numeric range.');
  }
  return [Number(match[1]), Number(match[2])];
}

function checkIsEdge(value: number, step: number, offset: number): boolean {
  const steps = (value + offset) / step;
  return Math.abs(steps - Math.round(steps)) < 0.01;
}
