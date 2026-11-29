import type {FrameLocator, Page} from '@playwright/test';
import * as v from 'valibot';

import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

/** Each native language starts its kernel and chart packages on its first run. */
const FIRST_RUN_MS = 240_000;
const NATIVE_TEST_MS = 2 * FIRST_RUN_MS;
const VEGA_TEST_MS = 120_000;

/** A fallback font differs by more than this share of the actual chart measure. */
const FIT_TOLERANCE = 0.025;
const LEGEND_PADDING = 8;
const EDGE_TOLERANCE_PX = 3.5;

const FONT_FILES = '**/fonts/typerion-sans-latin-*.woff2';
const MAX_ERROR_TEXT = 300;

const NATIVE_NOTEBOOK = `---
typerion: 1
title: Native chart fonts
---

\`\`\`r {#rfont}
typerion::chart(plot(1:3, main = "Jan 2025, 東京", xlab = "Wide Words Here"), alt = "R")
\`\`\`

\`\`\`python {#pyfont}
import json
import matplotlib.pyplot as plt
from typerion.view import chart

fig, ax = plt.subplots()
ax.plot([1, 2, 3])
ax.set_title('Jan 2025', fontweight='bold')
ax.set_xlabel('Wide Words Here')
chart(fig, alt='Python')
renderer = fig.canvas.get_renderer()
print(json.dumps({t.get_text(): float(t.get_window_extent(renderer).width * 72 / fig.dpi) for t in [ax.title, ax.xaxis.label]}))
\`\`\`
`;

const VEGA_NOTEBOOK = `---
typerion: 1
title: Delayed chart font
---

\`\`\`ts {#vegafont}
import {chart} from 'typerion:view';

chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Font',
  data: {values: [{when: 'Thursday afternoons', count: 3}, {when: 'Wide Words Here', count: 5}]},
  mark: 'bar',
  encoding: {x: {field: 'count', type: 'quantitative'}, color: {field: 'when', type: 'nominal'}},
  config: {legend: {fillColor: '#eee', padding: ${LEGEND_PADDING}}}
});
\`\`\`
`;

/*
 * Schemas.
 */

const widthSchema = v.pipe(v.number(), v.finite(), v.minValue(Number.MIN_VALUE));
const pythonWidthsSchema = v.strictObject({'Jan 2025': widthSchema, 'Wide Words Here': widthSchema});

/*
 * Inferred types.
 */

type PythonWidths = v.InferOutput<typeof pythonWidthsSchema>;

/*
 * Tests.
 */

test('R and Matplotlib draw words at the widths their real renderers measured', async ({
  context,
  page
}, testInfo) => {
  test.setTimeout(NATIVE_TEST_MS);
  await context.addInitScript(() => {
    if (location.hostname.endsWith('.localhost')) {
      document.cookie = 'chart-font-probe=notebook; Path=/; SameSite=None; Secure';
    }
  });
  const fontRequests = new Map<string, Promise<Record<string, string>>>();
  context.on('request', request => {
    if (/\/assets\/typerion-sans-latin-(400|600)-[^/]+\.woff$/.test(new URL(request.url()).pathname)) {
      fontRequests.set(request.url(), request.allHeaders());
    }
  });
  const errors = collectErrors(page);
  await openNotebookText(page, 'native-fonts.typerion.md', NATIVE_NOTEBOOK);
  await expect
    .poll(() =>
      page
        .frameLocator('iframe[title="Notebook runtime"]')
        .locator('html')
        .evaluate(() => document.cookie)
    )
    .toBe('chart-font-probe=notebook');
  await runCell(page, 'rfont');
  const rChart = figureOf(page, 'rfont');
  await expect(rChart.locator('svg[aria-label="R"] text').first()).toBeAttached({timeout: FIRST_RUN_MS});
  await expect(rChart.locator('svg')).toContainText('東京');
  await expect(rChart.locator('svg')).toContainText('Wide Words Here');
  const rFits = await rChart.locator('svg').evaluate(svg =>
    [...svg.querySelectorAll<SVGTextElement>('text')].map(text => {
      const width = Number(text.getAttribute('textLength'));
      if (!Number.isFinite(width) || width <= 0) {
        throw new Error(`The R word "${text.textContent}" has no positive measured width.`);
      }
      const natural = text.cloneNode(true) as SVGTextElement;
      natural.removeAttribute('textLength');
      text.after(natural);
      try {
        return {word: text.textContent, ratio: natural.getComputedTextLength() / width};
      } finally {
        natural.remove();
      }
    })
  );
  for (const {word, ratio} of rFits) {
    expect(Math.abs(ratio - 1), `R's "${word}"`).toBeLessThan(FIT_TOLERANCE);
  }

  await runCell(page, 'pyfont');
  const pythonChart = figureOf(page, 'pyfont');
  await expect(pythonChart.locator('svg[aria-label="Python"] text').first()).toBeAttached({
    timeout: FIRST_RUN_MS
  });
  const printed = await page.locator('#cell-pyfont').getByRole('list', {name: 'Console output'}).innerText();
  const packet = /\{[^\n]*\}/.exec(printed)?.[0];
  if (packet === undefined) {
    throw new Error('The native Matplotlib renderer did not print its word widths.');
  }
  const measured = readPythonWidths(JSON.parse(packet));
  const drawn = readPythonWidths(
    await pythonChart
      .locator('svg')
      .evaluate(
        (svg, words) =>
          Object.fromEntries(
            [...svg.querySelectorAll<SVGTextElement>('text')]
              .filter(text => words.includes(text.textContent ?? ''))
              .map(text => [text.textContent, text.getComputedTextLength()])
          ),
        Object.keys(measured)
      )
  );
  for (const word of ['Jan 2025', 'Wide Words Here'] as const) {
    expect(Math.abs(drawn[word] / measured[word] - 1), `Matplotlib's "${word}"`).toBeLessThan(FIT_TOLERANCE);
  }
  expect(errors).toEqual([]);
  const sentFontHeaders = await Promise.all(fontRequests.values());
  expect(sentFontHeaders.map(headers => headers.cookie)).toEqual([undefined, undefined]);
  await testInfo.attach('native-font-widths', {
    body: JSON.stringify({r: rFits, python: {measured, drawn}}),
    contentType: 'application/json'
  });
});

test('a Vega legend fits the actual chart font when its files arrive late', async ({page}, testInfo) => {
  test.setTimeout(VEGA_TEST_MS);
  const errors = collectErrors(page);
  const requested = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(FONT_FILES, async route => {
    if (new URL(route.request().frame().url()).pathname !== '/display.html') {
      await route.fallback();
      return;
    }
    requested.resolve();
    await release.promise;
    await route.fallback();
  });
  const figure = figureOf(page, 'vegafont');
  const legend = figure.locator('svg .role-legend').first();
  try {
    await openNotebookText(page, 'delayed-font.typerion.md', VEGA_NOTEBOOK);
    await runCell(page, 'vegafont');
    await requested.promise;
    await expect(figure.locator('[data-display]')).toBeAttached();
    await expect(legend).not.toBeAttached();
  } finally {
    release.resolve();
  }
  await expect(legend).toBeAttached({timeout: FIRST_RUN_MS});
  await legend.evaluate(() => document.fonts.ready.then(() => undefined));
  const gap = await legend.evaluate(group => {
    const box = group.querySelector('.background')?.getBoundingClientRect();
    if (box === undefined) {
      throw new Error('The real Vega legend has no background to measure.');
    }
    const right = Math.max(
      ...[...group.querySelectorAll('.role-legend-label text')].map(
        text => text.getBoundingClientRect().right
      )
    );
    return box.right - right;
  });
  expect(Math.abs(gap - LEGEND_PADDING)).toBeLessThan(EDGE_TOLERANCE_PX);
  expect(errors).toEqual([]);
  await testInfo.attach('vega-font-padding', {
    body: JSON.stringify({gap}),
    contentType: 'application/json'
  });
});

/*
 * Helpers.
 */

/** @sideEffect Runs the actual authored cell through its visible action. */
async function runCell(page: Page, name: string): Promise<void> {
  await page.getByRole('button', {name: `Run cell ${name}`, exact: true}).click();
}

function figureOf(page: Page, name: string): FrameLocator {
  return page.frameLocator(`iframe[title="Figure of cell ${name}"]`);
}

function readPythonWidths(value: unknown): PythonWidths {
  const parsed = v.safeParse(pythonWidthsSchema, value);
  if (!parsed.success) {
    throw new Error(`The measured chart words are invalid: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

/**
 * Navigation cancels module loads, and the checker probes declaration paths that may not exist.
 * @sideEffect Registers page error listeners.
 */
function collectErrors(page: Page): readonly string[] {
  const errors: string[] = [];
  let isLeaving = false;
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      isLeaving = true;
    }
  });
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) {
      isLeaving = false;
    }
  });
  page.on('pageerror', error => {
    if (!isLeaving) {
      errors.push(String(error).slice(0, MAX_ERROR_TEXT));
    }
  });
  page.on('console', message => {
    if (message.type() === 'error' && !isLeaving && !message.text().startsWith('Failed to load resource')) {
      errors.push(message.text().slice(0, MAX_ERROR_TEXT));
    }
  });
  return errors;
}
