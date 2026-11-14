import {expect, test} from '@playwright/test';
import type {Locator, Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';

const LOAD_MS = 180_000;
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

\`\`\`toml {.lock}
[pypi]
plotly = { version = "7.1.0", sha256 = "dbb7fa18afce40d0a8e80d1bf162eceb3faa0ce5a77fe741ad09a74cf78f53f3" }

[cran]
"R6" = { version = "2.6.1", sha256 = "134d30277b1c64afe9ae31a4a52857822bc21d32db46479eb3ea2f3a7397c8d6" }
"RColorBrewer" = { version = "1.1-3", sha256 = "cf5564fee1b54d547dd5656afbea17e34d48f74ef97b376e495dd4e223ecafc9" }
"Rcpp" = { version = "1.1.2", sha256 = "87746dcb2b15bb70f944a9585287d5e2876fc7dcb120473d2cb27b9a2ed410b4" }
"S7" = { version = "0.2.2", sha256 = "76b7d1dcbab977c592a2d951a07336f509243c34fa0d56f6c2c56f2b71c3aec4" }
"askpass" = { version = "1.2.1", sha256 = "b29aac1368da363a2248e76bb8f0e969aeb100f7d593550b0fc2bb40a731329b" }
"base64enc" = { version = "0.1-6", sha256 = "653b7f3d1b17d33e5a502cf28a64a70e1a19a8784ca021e1d4a493ad28c5751a" }
"bslib" = { version = "0.12.0", sha256 = "57e5979f17df017b5d9fdc0387b928de9c4e211415f79429ab32bc54cc2da861" }
"cachem" = { version = "1.1.0", sha256 = "7969192f9f44370ed4623bf70a41d24d6945a29309c136f41de4a80b979e02db" }
"cli" = { version = "3.6.6", sha256 = "efa9c2b12c2da09cccb0a27d2e7a079ebd4c38fc1d03560d599f7634eb7f9932" }
"crosstalk" = { version = "1.2.2", sha256 = "ee5b94677b013093da3808c9c279736e63dd91caad05faf1c44c66a84a2febdf" }
"curl" = { version = "8.0.0", sha256 = "fc3624f2b39738538790820643ecc993766bb6c14c36b84328bb03f7d5eedb27" }
"data.table" = { version = "1.18.6.1", sha256 = "087d1fc68eb220195a2ef746fd6dc980e38087c40e3e61a1dd1c1f389734d9bb" }
"digest" = { version = "0.6.39", sha256 = "0531577e58efa9e61aeb4505c31766c53507d7bb59db9c4ce0ed2e7e9e862d07" }
"dplyr" = { version = "1.2.1", sha256 = "58c606c81e4539318c705f6d40a640b4cc9121e60aac3e3632d0029cf6841d08" }
"evaluate" = { version = "1.0.5", sha256 = "78e951393968c4d2298d9ea380bb06ab31f037dc9eaf74fac9b59a77c3801c3c" }
"farver" = { version = "2.1.2", sha256 = "f7555f2c1926f88d431ff1919c81cff48ff6eadc09de4471610312695be6cea8" }
"fastmap" = { version = "1.2.0", sha256 = "36e93325b3dcd5ee530f7c0b50591d76d2f1ea1f097f5df559eb5f2a198c7894" }
"fontawesome" = { version = "0.5.3", sha256 = "e188a86551f8d19e4916ea7dcfd3ad4453dcae15ef2856006acd97fb064f0f1e" }
"fs" = { version = "2.1.0", sha256 = "c5c986963981c09e40a50cd4ff3b1cc98f2f7758880f7fcc91a71855a96c9d9b" }
"generics" = { version = "0.1.4", sha256 = "a9c7ca26beaef02a95fb0c971a9a1a5b8e09db3d99baf17796537d2bf9a396bc" }
"ggplot2" = { version = "4.0.3", sha256 = "1a299608d88c92d5741666229c1125848e4c210b0624ebd0012af97957976ae6" }
"glue" = { version = "1.8.1", sha256 = "3b025aa5fd067ad9b87fecd219e561d4537d488b33581af8beabe2b06024d44d" }
"gtable" = { version = "0.3.6", sha256 = "dae6408ed2ed1d759e50c5fb7e45f81348ff3f4f914cb418ac12bdeaae2ee80b" }
"highr" = { version = "0.12", sha256 = "007f33651dca953ffa35db7362776aa8a00993c6f3986c46cfdc2e0759581871" }
"htmltools" = { version = "0.5.9", sha256 = "da0dc3613ead15982c5833088336ca87da4d46357293eab629e8550bbe4f196b" }
"htmlwidgets" = { version = "1.6.4", sha256 = "abe7fa9b13a349b06c2811d3f6aa76da33f77478115615ab4c2a5a7fbb879bc0" }
"httr" = { version = "1.4.9", sha256 = "695fef0dbb6917e87a8d3f445bcb8b60f6ec73fd1b06abed908d90281f953797" }
"isoband" = { version = "0.3.0", sha256 = "bc7494f286084e8861331256df0f6ab27e519e1797e807ec100db1116d3e7a8e" }
"jquerylib" = { version = "0.1.4", sha256 = "e7ed09a45fb6cb210917829ce216ddee242b1299bab40a21d4a57d6cc11171a7" }
"jsonlite" = { version = "2.0.0", sha256 = "35df0622339690661adc69521caab76a7b54e3a2f39b4b0d53832d2be3ccd5ea" }
"knitr" = { version = "1.52", sha256 = "7d6a45ce61a39380eae654dbcf1cc79b9a4f4d3d06560e20c08fd017faaf80ac" }
"labeling" = { version = "0.4.3", sha256 = "1d89f92c8b15aee3b4f9c8c6c0e7697f79c515558c274279fddfd03a34a6d63d" }
"later" = { version = "1.4.2.9000", sha256 = "8c3bcdba50ca0e750838646b673aa1b812965daf0386caa7e026ee8c359b41e7" }
"lazyeval" = { version = "0.2.3", sha256 = "0a7b5b8c75a5ab7333904dc75e15391491ea92f8a6b0eae5b53e5153d04fc137" }
"lifecycle" = { version = "1.0.5", sha256 = "c2f8c5905f58b4526c3b68c6163f891b9a12f81d7e50347ad49a70b1f6592527" }
"magrittr" = { version = "2.0.5", sha256 = "ff7c81a6839f611a9a7d16b2e03ba6e99859992128012f8e9d3d7a8ef1ad5588" }
"memoise" = { version = "2.0.1", sha256 = "7da9b51e86280589539d5e3f6962fb425c06a5e1e75b60c18204e327a15c09ba" }
"mime" = { version = "0.13", sha256 = "7f0a9a67eda4ee13464431c5f800571bae9207ab834bf42a1e576108339e1972" }
"openssl" = { version = "2.4.2", sha256 = "406e3506b99a0c18285c907cd60efc856613ce3a2c31d6939b860f3981769211" }
"otel" = { version = "0.2.0", sha256 = "722eed201325be994c5ce729f0d016571b9987c51193e87134fd2fe65d6ce09b" }
"pillar" = { version = "1.11.1", sha256 = "40c9fcfbfd39a0aa3e7ea784b73abcd7a0a1d4677628bb394ab0c56a0aad9be6" }
"pkgconfig" = { version = "2.0.3", sha256 = "fc97bdb16f209e9e79fc8e64234a1bb1263035f5f244ea8b748885b28e3c5d97" }
"plotly" = { version = "4.12.1", sha256 = "771184a397887c6336f1cb6c35e0f1e8e4c781e0eaad26413b8de7c27044d5da" }
"promises" = { version = "1.5.0", sha256 = "97e433dc346d150dd8d953385fc8cff4019e3f653464facd8c6ad66715671a39" }
"purrr" = { version = "1.2.2", sha256 = "bd87e3e08ace87d8d6be7a47f4d2620843f15beb2f6e54f28eb90b1bdbb731e0" }
"rappdirs" = { version = "0.3.4", sha256 = "4410b3b4815e111a668b7f4874b2c058e2bc8f3d7f3f2c3f2e3d9fc52c2881ee" }
"rlang" = { version = "1.3.0", sha256 = "c5562dc07b5d3c62fb85ee856a670b83105ba7793c778a30c1d9512d914e208a" }
"rmarkdown" = { version = "2.32", sha256 = "22a92d75aab2b29dc3a8a9fd11d15ecf1dd08e26ee35b6254d5c00473a597322" }
"sass" = { version = "0.4.10.9000", sha256 = "3dc33e560c954539dc0f79fcbb9a047657de9f51e5e5281eda0e2f6e4ba1fc3a" }
"scales" = { version = "1.4.0", sha256 = "1e3fd9c44c6bba3ea2911ee8a2ee9a8cf5a47013a2ca6db8862cb10a1512ba96" }
"stringi" = { version = "1.8.9", sha256 = "9dbaf879802701c962215cea056873187e4034ea8aa4d9c3309871c3fa190a1c" }
"stringr" = { version = "1.6.0", sha256 = "be6e72ef1c8ddecbf44aa42a7ba7c7a333645e218ab57f92992a8a5b7a4030f3" }
"sys" = { version = "3.4.3", sha256 = "03b1e6d701c6ce782417259fac8f48f67870430a19cf187b806a41ff57364909" }
"tibble" = { version = "3.3.1", sha256 = "b7f65a179045923b66d9e749aac9c9183b32eef1c4b1a7242eb889f07b948578" }
"tidyr" = { version = "1.3.2", sha256 = "78ce1111b32640d981f9e5ff92095c7b3d21fb7ef1a39238fb1643f3359ace95" }
"tidyselect" = { version = "1.2.1", sha256 = "df3668720dcce42a097cdef7e92d344dfd069a913647cbc1c0fa19ed0704285b" }
"tinytex" = { version = "0.61", sha256 = "3ebec7f4d56559091a77ad768d6b5c6fa8efe5c093aa4a94bd13c7f9456193be" }
"utf8" = { version = "1.2.6", sha256 = "51702a5960a8e85bca8a9064c37ec2f006f9f2655b1e8f35b7c6ef18362340c3" }
"vctrs" = { version = "0.7.3", sha256 = "42cc19d325e7de2160490273d97099049f261e8b6c3e6736391d96e43923798d" }
"viridisLite" = { version = "0.4.3", sha256 = "cbb327d9e0efe61bfa40ba89c9af3dc05fc5bd76ea69fc485ef3f64fe1785983" }
"withr" = { version = "3.0.3", sha256 = "65530833ac1e34d41a8e991aab69713aae1a24500af11257b637256af7cc2195" }
"xfun" = { version = "0.61", sha256 = "62e6499ecbf49a3a2fc7343ac836c91c80f4d6bab5edeaed97fc1450230ff686" }
"yaml" = { version = "2.3.12", sha256 = "027e4bd87fcd16d0ba744dd41c51e2eb711c07d873f6050e65c8daf454d74f13" }
\`\`\`
`;

test.beforeEach(async ({page}) => {
  page.setDefaultTimeout(RERUN_MS);
  await openNotebookText(page, 'plotly-picks.typerion.md', NOTEBOOK);
});

test('a multi-trace lasso retains dates, queryable rows and fresh-body ownership', async ({page}) => {
  test.setTimeout(2 * LOAD_MS);

  await run(page, 'scatter');
  const scatter = figure(page, 'scatter');
  const points = scatter.locator('.scatterlayer .point');
  await expect(points).toHaveCount(4, {timeout: LOAD_MS});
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
  await expect.poll(() => oldPlot.evaluate(element => element.isConnected), {timeout: LOAD_MS}).toBe(false);
  await expect(scatter.locator('.scatterlayer .point')).toHaveCount(4, {timeout: LOAD_MS});
  await expect(scatterResult).toHaveText('2026-01-03:3', {timeout: LOAD_MS});
  await page.mouse.up();
  await expect(scatterResult).toHaveText('2026-01-03:3', {timeout: RERUN_MS});
  await pickMark(page, 'scatter', points.first());
  await expect(scatterResult).toHaveText('2026-01-01:1,2026-01-03:3', {timeout: RERUN_MS});
});

test('R pie picks preserve input identities after slice sorting and clear to typed empty rows', async ({
  page
}) => {
  test.setTimeout(2 * LOAD_MS);

  await run(page, 'pie');
  const pie = figure(page, 'pie');
  await expect(pie.locator('.pielayer .slice path')).toHaveCount(2, {timeout: LOAD_MS});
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
  test.setTimeout(2 * LOAD_MS);

  await run(page, 'geo');
  const geo = figure(page, 'geo');
  await expect(geo.locator('.scattergeo .point')).toHaveCount(2, {timeout: LOAD_MS});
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
  test.setTimeout(2 * LOAD_MS);

  await run(page, 'tree');
  const tree = figure(page, 'tree');
  await expect(tree.locator('.treemaplayer')).toContainText('North', {timeout: LOAD_MS});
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
  await expect(trees.locator('.treemaplayer')).toContainText('North', {timeout: LOAD_MS});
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

async function run(page: Page, name: string): Promise<void> {
  await page.getByRole('button', {name: `Run cell ${name}`, exact: true}).click();
}

function figure(page: Page, name: string) {
  return page.frameLocator(`iframe[title="Figure of cell ${name}"]`);
}

function result(page: Page, name: string) {
  return page.getByRole('table').filter({hasText: name}).getByRole('cell');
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
