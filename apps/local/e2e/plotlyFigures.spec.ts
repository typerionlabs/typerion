import {writeFile} from 'node:fs/promises';

import type {Page} from '@playwright/test';

import {choosePreview, LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type ScenePaint = {samples: number; redPixels: number; width: number; height: number; wasLost: boolean};
type NativeScene = {readonly staticMode?: boolean; readonly glplot?: {readonly canvas?: HTMLCanvasElement}};
type FigureColors = {
  readonly page: readonly string[];
  readonly traces: readonly string[];
  readonly gradient: readonly string[];
};
type ExpressFigure = 'express-default' | 'express-author' | 'scale-default' | 'scale-author';

/*
 * Constants.
 */

const PAINT_MS = 60_000;
const MIN_RED_PIXELS = 40;
const LONG_TITLE = "Seattle's rain against its high, each day of 2025 by kind";
const PHONE = {width: 390, height: 844};
const WIDE = {width: 1440, height: 1000};
const NOTEBOOK = `---
typerion: 1
title: Plotly figures
---

\`\`\`python {#scene}
from typerion.view import chart
import plotly.graph_objects as go

figure = go.Figure(go.Scatter3d(
    x=[0, 1, 2, 3], y=[0, 1, 0, 1], z=[0, 1, 2, 3],
    mode='markers', marker={'size': 16, 'color': '#ff0000'}))
figure.update_layout(scene={'bgcolor': 'white'}, paper_bgcolor='white')
chart(figure, alt='Red three-dimensional points')
\`\`\`

\`\`\`python {#express-default}
from typerion.view import chart
import pandas as pd
import plotly.express as px

data = pd.DataFrame({'x': [1, 2, 3, 4], 'y': [2, 4, 3, 5], 'kind': ['A', 'A', 'B', 'B']})
chart(px.scatter(data, x='x', y='y', color='kind'), alt='Default Express colors')
\`\`\`

\`\`\`python {#express-author}
from typerion.view import chart
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go

data = pd.DataFrame({'x': [1, 2, 3, 4], 'y': [2, 4, 3, 5], 'kind': ['A', 'A', 'B', 'B']})
author = go.layout.Template(layout={'colorway': ['navy', 'gold']})
chart(px.scatter(data, x='x', y='y', color='kind', template=author), alt='Authored Express colors')
\`\`\`

\`\`\`python {#scale-default}
from typerion.view import chart
import pandas as pd
import plotly.express as px

data = pd.DataFrame({'x': [1, 2, 3, 4], 'y': [2, 4, 3, 5], 'weight': [0, 1, 2, 3]})
chart(px.scatter(data, x='x', y='y', color='weight'), alt='Default Express scale')
\`\`\`

\`\`\`python {#scale-author}
from typerion.view import chart
import pandas as pd
import plotly.express as px

data = pd.DataFrame({'x': [1, 2, 3, 4], 'y': [2, 4, 3, 5], 'weight': [0, 1, 2, 3]})
chart(px.scatter(data, x='x', y='y', color='weight', color_continuous_scale=['white', 'black']), alt='Authored Express scale')
\`\`\`

\`\`\`r {#pie}
library(plotly)
typerion::chart(plot_ly(labels = c('North', 'South'), values = c(2, 3), type = 'pie', textinfo = 'label+value'), alt = 'Regional shares')
\`\`\`

\`\`\`r {#flow}
library(plotly)
typerion::chart(plot_ly(type = 'sankey', node = list(label = c('Source', 'Middle', 'End')), link = list(source = c(0, 1), target = c(1, 2), value = c(4, 7))))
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

/*
 * Tests.
 */

test('a Plotly title wraps below the mode bar and its legend moves under the phone chart and back', async ({
  page
}) => {
  test.setTimeout(2 * LANGUAGE_LOAD_MS);
  await page.setViewportSize(PHONE);
  await openNotebookText(
    page,
    'responsive-plotly.typerion.md',
    NOTEBOOK.replace(
      "color='kind'), alt='Default Express colors'",
      `color='kind', title=${JSON.stringify(LONG_TITLE)})`
    )
  );
  await runCell(page, 'express-default');
  const chart = page.frameLocator('iframe[title="Figure of cell express-default"]').locator('[data-display]');
  const title = chart.locator('.gtitle');
  // Preview waits for the Python lane, so it is chosen once the chart has drawn.
  await expect(title).toContainText('Seattle', {timeout: LANGUAGE_LOAD_MS});
  await choosePreview(page);
  await expect(title).toContainText('Seattle', {timeout: LANGUAGE_LOAD_MS});
  await expect.poll(() => title.locator('tspan.line').count()).toBeGreaterThan(1);
  const box = await chart.boundingBox();
  const modeBar = await chart.locator('.modebar').boundingBox();
  if (box === null || modeBar === null) {
    throw new Error('The chart or mode bar has no bounds.');
  }
  for (const line of await title.locator('tspan.line').all()) {
    const bounds = await line.boundingBox();
    if (bounds === null) {
      throw new Error('A wrapped title line has no bounds.');
    }
    expect(bounds.x).toBeGreaterThanOrEqual(box.x);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(box.x + box.width);
    expect(bounds.y).toBeGreaterThanOrEqual(modeBar.y + modeBar.height);
  }
  const readLegendSide = (): Promise<string> =>
    chart.locator('.js-plotly-plot').evaluate(plot => {
      const native = plot as unknown as {_fullLayout: {legend: {orientation: string}}};
      return native._fullLayout.legend.orientation;
    });
  await expect.poll(readLegendSide).toBe('h');
  const plotBox = await chart.locator('.nsewdrag').boundingBox();
  const legendBox = await chart.locator('.legend').boundingBox();
  if (plotBox === null || legendBox === null) {
    throw new Error('The chart lost its plot or legend.');
  }
  expect(legendBox.y).toBeGreaterThanOrEqual(plotBox.y + plotBox.height);
  await page.setViewportSize(WIDE);
  await expect(title.locator('tspan.line')).toHaveCount(0);
  await expect(title).toHaveText(LONG_TITLE);
  await expect.poll(readLegendSide).toBe('v');
  const widePlot = await chart.locator('.nsewdrag').boundingBox();
  const wideLegend = await chart.locator('.legend').boundingBox();
  if (widePlot === null || wideLegend === null) {
    throw new Error('The wide chart lost its plot or legend.');
  }
  expect(wideLegend.x).toBeGreaterThanOrEqual(widePlot.x + widePlot.width);
});

test('native Python and R Plotly figures paint under display CSP and retain their data', async ({
  page
}, testInfo) => {
  test.setTimeout(4 * LANGUAGE_LOAD_MS);
  await page.addInitScript(observeScenePaint, MIN_RED_PIXELS);
  await openNotebookText(page, 'plotly.typerion.md', NOTEBOOK);
  const displayResponse = page.waitForResponse(
    response => new URL(response.url()).pathname === '/display.html',
    {timeout: LANGUAGE_LOAD_MS}
  );
  await runCell(page, 'scene');
  const policy = (await displayResponse).headers()['content-security-policy'];
  if (policy === undefined) {
    throw new Error('The actual display response sent no CSP.');
  }
  expect(policy).not.toContain("'unsafe-eval'");

  const frame = page.locator('iframe[title="Figure of cell scene"]');
  const scene = page.frameLocator('iframe[title="Figure of cell scene"]');
  const canvas = scene.locator('.gl-container canvas:visible').first();
  await expect(canvas).toBeVisible({timeout: LANGUAGE_LOAD_MS});
  await canvas.scrollIntoViewIfNeeded();
  await expect
    .poll(
      async () => {
        return canvas.evaluate(
          element => (Reflect.get(element, 'typerionScenePaint') as ScenePaint | undefined)?.redPixels ?? 0
        );
      },
      {timeout: PAINT_MS}
    )
    .toBeGreaterThanOrEqual(MIN_RED_PIXELS);
  const native = await canvas.evaluate(element => {
    const plot = element.closest('.js-plotly-plot') as unknown as {
      readonly _fullLayout?: {readonly scene?: {readonly _scene?: NativeScene}};
    } | null;
    const drawn = plot?._fullLayout?.scene?._scene;
    return {
      staticMode: drawn?.staticMode,
      canvasMatches: drawn?.glplot?.canvas === element,
      connected: element.isConnected,
      bounds: element.getBoundingClientRect().toJSON(),
      paint: Reflect.get(element, 'typerionScenePaint') as ScenePaint | undefined
    };
  });
  expect(native.staticMode).toBe(false);
  expect(native.canvasMatches).toBe(true);
  expect(native.connected).toBe(true);
  expect(native.paint?.wasLost).toBe(false);
  const capture: {image?: Buffer; pixels?: {count: number; bounds: number[]; width: number; height: number}} =
    {};
  await expect
    .poll(
      async () => {
        const image = await canvas.screenshot();
        const pixels = await page.evaluate(async encoded => {
          const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], {type: 'image/png'}));
          const surface = document.createElement('canvas');
          surface.width = bitmap.width;
          surface.height = bitmap.height;
          const context = surface.getContext('2d');
          if (context === null) {
            throw new Error('Could not inspect the displayed scene screenshot.');
          }
          context.drawImage(bitmap, 0, 0);
          bitmap.close();
          const imageData = context.getImageData(0, 0, surface.width, surface.height).data;
          let count = 0;
          let left = surface.width;
          let top = surface.height;
          let right = -1;
          let bottom = -1;
          for (let offset = 0; offset < imageData.length; offset += 4) {
            if (imageData[offset] <= 180 || imageData[offset + 1] >= 80 || imageData[offset + 2] >= 80) {
              continue;
            }
            const index = offset / 4;
            const x = index % surface.width;
            const y = Math.floor(index / surface.width);
            count += 1;
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x);
            bottom = Math.max(bottom, y);
          }
          return {count, bounds: [left, top, right, bottom], width: surface.width, height: surface.height};
        }, image.toString('base64'));
        capture.image = image;
        capture.pixels = pixels;
        return pixels.count;
      },
      {timeout: PAINT_MS, message: 'The visible 3D canvas must contain actual red marker geometry'}
    )
    .toBeGreaterThan(MIN_RED_PIXELS);
  if (capture.image === undefined || capture.pixels === undefined) {
    throw new Error('The painted scene was not captured.');
  }
  expect(capture.pixels.bounds[2]).toBeGreaterThan(capture.pixels.bounds[0]);
  expect(capture.pixels.bounds[3]).toBeGreaterThan(capture.pixels.bounds[1]);
  await writeFile(testInfo.outputPath('scene-canvas.png'), capture.image);
  await writeFile(
    testInfo.outputPath('scene-evidence.json'),
    JSON.stringify({policy, frame: await frame.boundingBox(), native, screenshot: capture.pixels}, null, 2)
  );

  await expectExpressFigures(page);

  await runCell(page, 'pie');
  const pie = page.frameLocator('iframe[title="Figure of cell pie"]');
  await expect(pie.locator('.pielayer .slice path')).toHaveCount(2, {timeout: LANGUAGE_LOAD_MS});
  await expect(pie.locator('.pielayer')).toContainText('North');
  await expect(pie.locator('.pielayer')).toContainText('South');
  await page.getByRole('button', {name: 'Show data', exact: true}).last().click();
  const pieTable = page.getByRole('table').filter({hasText: 'North'});
  await expect(pieTable.getByRole('row').filter({hasText: 'North'})).toContainText('2');
  await expect(pieTable.getByRole('row').filter({hasText: 'South'})).toContainText('3');
  await page.getByRole('button', {name: 'Hide data', exact: true}).click();

  await runCell(page, 'flow');
  const flow = page.frameLocator('iframe[title="Figure of cell flow"]');
  await expect(flow.locator('.sankey-link')).toHaveCount(2, {timeout: LANGUAGE_LOAD_MS});
  await expect(flow.locator('.sankey-node')).toHaveCount(3);
  await expect(flow.locator('.sankey')).toContainText('Middle');
  await page.getByRole('button', {name: 'Show data', exact: true}).last().click();
  const flowTable = page.getByRole('table').filter({hasText: 'Source'});
  await expect(flowTable.getByRole('row').nth(1).getByRole('cell')).toHaveText(['Source', 'Middle', '4']);
  await expect(flowTable.getByRole('row').nth(2).getByRole('cell')).toHaveText(['Middle', 'End', '7']);
});

test('R Plotly defaults use the page palette without changing authored colors or opacity', async ({page}) => {
  test.setTimeout(3 * LANGUAGE_LOAD_MS);
  const cells = [
    ['r-default', 'ggplotly(ggplot(data, aes(x, y, colour = kind)) + geom_point())'],
    [
      'r-author',
      'ggplotly(ggplot(data, aes(x, y, colour = kind)) + geom_point(alpha = 0.4) + scale_colour_manual(values = c("#F8766D", "#00BFC4")))'
    ],
    ['r-plotly', 'plot_ly(data, x = ~x, y = ~y, color = ~kind, type = "scatter", mode = "markers")']
  ] as const;
  const source = cells
    .map(
      ([name, figure]) => `\`\`\`r {#${name}}
library(plotly)
library(ggplot2)
data <- data.frame(x = c(1, 2), y = c(3, 4), kind = c("A", "B"))
typerion::chart(${figure})
\`\`\`
`
    )
    .join('\n');
  await openNotebookText(
    page,
    'r-plotly-colors.typerion.md',
    NOTEBOOK.replace('```toml {.lock}', `${source}\n\`\`\`toml {.lock}`)
  );
  for (const [name] of cells) {
    await runCell(page, name);
    const output = page.frameLocator(`iframe[title="Figure of cell ${name}"]`).locator('[data-display]');
    await expect(output.locator('.scatterlayer path.point')).toHaveCount(2, {timeout: LANGUAGE_LOAD_MS});
    await expect(output.locator('.scatterlayer path.point').first()).toBeVisible();
    const colors = await output.evaluate(readFigureColors);
    expect(colors.traces).toEqual(name === 'r-author' ? ['#f8766d', '#00bfc4'] : colors.page);
    if (name === 'r-author') {
      for (const point of await output.locator('.scatterlayer path.point').all()) {
        await expect(point).toHaveCSS('opacity', '0.4');
      }
    }
  }
  await page.emulateMedia({colorScheme: 'dark'});
  for (const name of ['r-default', 'r-plotly']) {
    const output = page.frameLocator(`iframe[title="Figure of cell ${name}"]`).locator('[data-display]');
    const colors = await output.evaluate(readFigureColors);
    expect(colors.traces).toEqual(colors.page);
  }
});

/*
 * Helpers.
 */

/** @sideEffect Runs one native cell through the app's actual control. */
async function runCell(page: Page, name: string): Promise<void> {
  await page.getByRole('button', {name: `Run cell ${name}`, exact: true}).click();
}

/** The real marks and colorbar, normalized by the browser rather than by a copied color parser. */
function readFigureColors(root: Element): FigureColors {
  const context = root.ownerDocument.createElement('canvas').getContext('2d');
  if (context === null) {
    throw new Error('The color proof needs the browser color parser.');
  }
  const normalize = (ink: string): string => {
    if (!CSS.supports('color', ink)) {
      throw new Error(`The chart supplied no valid ink: ${ink}`);
    }
    context.fillStyle = ink;
    return context.fillStyle;
  };
  const style = getComputedStyle(root);
  const page = [1, 2].map(index => normalize(style.getPropertyValue(`--ts-chart-${index}`)));
  const traces = [...root.querySelectorAll('.scatterlayer .trace')].map(trace => {
    const point = trace.querySelector('path.point');
    if (point === null) {
      throw new Error('A scatter trace has no visible point.');
    }
    return normalize(getComputedStyle(point).fill);
  });
  const gradient: string[] = [];
  const colorbar = root.querySelector('.colorbar .cbfill');
  if (colorbar !== null) {
    const target = /#([^)"']+)/.exec(getComputedStyle(colorbar).fill)?.[1];
    const stops = root.ownerDocument.getElementById(target ?? '');
    if (stops === null) {
      throw new Error('The real colorbar has no gradient.');
    }
    for (const stop of stops.querySelectorAll('stop')) {
      gradient.push(normalize(getComputedStyle(stop).stopColor));
    }
  }
  return {page, traces, gradient};
}

/** @sideEffect Observes native default-framebuffer paint without drawing or changing GL state. */
function observeScenePaint(minimum: number): void {
  const observed = new WeakSet<WebGLRenderingContext | WebGL2RenderingContext>();
  const getContext: unknown = Object.getOwnPropertyDescriptor(
    HTMLCanvasElement.prototype,
    'getContext'
  )?.value;
  if (typeof getContext !== 'function') {
    throw new Error('The native canvas context method is missing.');
  }
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    const context = Reflect.apply(getContext, this, args);
    if (
      (context instanceof WebGLRenderingContext || context instanceof WebGL2RenderingContext) &&
      !observed.has(context)
    ) {
      observed.add(context);
      observe(this, context);
    }
    return context;
  } as typeof HTMLCanvasElement.prototype.getContext;

  function observe(canvas: HTMLCanvasElement, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    const reading: ScenePaint = {samples: 0, redPixels: 0, width: 0, height: 0, wasLost: false};
    Reflect.set(canvas, 'typerionScenePaint', reading);
    canvas.addEventListener('webglcontextlost', () => {
      reading.wasLost = true;
    });
    const pixels = {buffer: new Uint8Array(0), isQueued: false};
    const clear = gl.clear.bind(gl);
    gl.clear = function (mask: number): void {
      clear(mask);
      if (
        gl.getParameter(gl.FRAMEBUFFER_BINDING) !== null ||
        !canvas.isConnected ||
        canvas.closest('[data-plotly-figure]') === null ||
        pixels.isQueued ||
        reading.redPixels >= minimum
      ) {
        return;
      }
      pixels.isQueued = true;
      queueMicrotask(() => {
        pixels.isQueued = false;
        if (!checkCanReadFrame(canvas, gl)) {
          return;
        }
        readFrame(gl, reading, pixels);
      });
    };
  }

  function checkCanReadFrame(
    canvas: HTMLCanvasElement,
    gl: WebGLRenderingContext | WebGL2RenderingContext
  ): boolean {
    return (
      canvas.isConnected &&
      canvas.closest('[data-plotly-figure]') !== null &&
      !gl.isContextLost() &&
      gl.getParameter(gl.FRAMEBUFFER_BINDING) === null
    );
  }

  /** @sideEffect Samples only the native default framebuffer and retains its paint evidence. */
  function readFrame(
    gl: WebGLRenderingContext | WebGL2RenderingContext,
    reading: ScenePaint,
    pixels: {buffer: Uint8Array<ArrayBuffer>}
  ): void {
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    if (width === 0 || height === 0) {
      return;
    }
    const size = width * height * 4;
    if (pixels.buffer.length !== size) {
      pixels.buffer = new Uint8Array(size);
    }
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels.buffer);
    reading.samples += 1;
    reading.width = width;
    reading.height = height;
    reading.redPixels = Math.max(reading.redPixels, countRedPixels(pixels.buffer));
  }

  function countRedPixels(pixels: Uint8Array): number {
    let count = 0;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if (
        pixels[offset] > 180 &&
        pixels[offset + 1] < 80 &&
        pixels[offset + 2] < 80 &&
        pixels[offset + 3] > 0
      ) {
        count += 1;
      }
    }
    return count;
  }
}

/** @sideEffect Runs real Express producers and inspects their native SVG colors. */
async function expectExpressFigures(page: Page): Promise<void> {
  const names: readonly ExpressFigure[] = [
    'express-default',
    'express-author',
    'scale-default',
    'scale-author'
  ];
  for (const name of names) {
    await runCell(page, name);
    const output = page.frameLocator(`iframe[title="Figure of cell ${name}"]`).locator('[data-display]');
    await expect(output.locator('.scatterlayer path.point')).toHaveCount(4, {timeout: LANGUAGE_LOAD_MS});
    await expect(output.locator('.scatterlayer path.point').first()).toBeVisible();
    if (name.startsWith('scale-')) {
      await expect(output.locator('.colorbar .cbfill')).toBeVisible();
    }
    expectExpressPalette(name, await output.evaluate(readFigureColors));
  }
}

function expectExpressPalette(name: ExpressFigure, colors: FigureColors): void {
  switch (name) {
    case 'express-default': {
      expect(colors.traces).toEqual(colors.page);
      return;
    }
    case 'express-author': {
      expect(colors.traces).toEqual(['#000080', '#ffd700']);
      return;
    }
    case 'scale-default': {
      expect(colors.gradient).toHaveLength(9);
      expect(colors.gradient[0]).toBe('#440154');
      expect(colors.gradient.at(-1)).toBe('#fde725');
      return;
    }
    case 'scale-author': {
      expect(colors.gradient).toEqual(['#ffffff', '#000000']);
      return;
    }
  }
}
