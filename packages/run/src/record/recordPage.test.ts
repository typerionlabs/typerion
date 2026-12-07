import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {promisify} from 'node:util';

import {cacheTestAssets} from '@typerionlabs/config/testAssets';
import {readLibraryRecordedFigure} from '@typerionlabs/library/recorded-figures';
import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import {fillSandboxConfig, readSandboxFile} from '@typerionlabs/runtime/pages';
import {readRecordedFigure} from '@typerionlabs/runtime/recorded-figures';
import {FIGURE_PADDING, RECORDED_DRAWING_WIDTHS} from '@typerionlabs/runtime/recording';
import {RUNTIME_CHANNEL} from '@typerionlabs/runtime/schemas';
import {chromium} from 'playwright-core';
import type {Browser, Page} from 'playwright-core';
import {expect, onTestFinished, test, vi} from 'vite-plus/test';

import {fitFrameSizing, guardSteps, recordPage, sweepWidths} from '#/record/recordPage.ts';
import type {FrameSizing} from '#/record/recordPage.ts';

/*
 * Constants.
 */

/** Short, so a run that never ends passes its timeout at once. */
const RUN_TIMEOUT_MS = 200;

/** Long enough for browser startup, but shorter than the recorder's unfinished deadline. */
const EXIT_TIMEOUT_MS = 15_000;
const CHILD_RUN_TIMEOUT_MS = 60_000;

const runFile = promisify(execFile);

/**
 * A cell whose top shows on a short screen, with its figure under tall code, so scrolling to the cell
 * leaves the figure past the 400 px within which a reader loads its frame.
 */
const TALL_CELL_PAGE = `<body style="margin: 0">
  <div style="height: 200px"></div>
  <section data-cell="tall">
    <div style="height: 1200px"></div>
    <figure data-pending="true" style="margin: 0"></figure>
  </section>
  <div style="height: 2000px"></div>
</body>`;

/** A photo on another host, which a recorder's network refuses as a deployed egress does. */
const REFUSED_IMAGE = 'https://photos.example/observatory.jpg';

/** More figures than captures at once, so a bound that leaks would open more painters. */
const CONCURRENT_FIGURES = 5;
const PICTURE_CONCURRENCY = 2;

/**
 * One picture's budget where a frame never loads. A whole picture paints every width and appearance and
 * takes several seconds on a busy machine, so only the frame that never loads runs out of it.
 */
const STALLED_PICTURE_MS = 20_000;

/**
 * A library figure of each native kind, drawn by the real display frame. The Vega-Lite spec gets a width
 * of its own, which a saved picture needs.
 */
const NATIVE_FIGURES = [
  {
    kind: 'Matplotlib',
    language: 'py',
    source: 'import matplotlib.pyplot as plt\nplt.bar([1, 2, 3], [4, 5, 6])\nplt.show()',
    record: 'python-packages',
    hash: '583aa369a322ea4b8b0f20990f57462ed62f2c289e10d011f8de88c46f32be7f'
  },
  {
    kind: 'ggplot',
    language: 'r',
    source: 'library(ggplot2)\nd = data.frame(x=c(1,2), y=c(3,4))\nggplot(d, aes(x,y)) + geom_col()',
    record: 'parts-and-flows',
    hash: 'e7d011ca23067fe809630eaef2369e91b50fb2d6b243567ce7993f2b7d5a057e'
  },
  {
    kind: 'base R',
    language: 'r',
    source: 'plot(c(1, 2, 3), c(4, 5, 6))',
    record: 'charts',
    hash: '2a930e46cf3798688052ef81f88a45ddb15aa915acc44a0a40b52c183b55396f',
    // Its one degree sign is outside the chart font's Basic Latin, which no saved picture borrows.
    replace: ['°', ' deg']
  },
  {
    kind: 'Vega-Lite',
    language: 'py',
    source: 'chart = 1',
    record: 'charts',
    hash: '52c293e236a68bb55155f9b3e4682f01ed00c06743b4232c6500c9feac62a1cf',
    specWidth: 300
  }
] as const;

/**
 * A drawing that is not native and lays out again at each width, as a Plotly chart does: its band
 * stretches to the width while its mark keeps its size. A picture shown at another width than it was taken
 * would stretch, squeeze or scale the mark.
 */
const RESPONSIVE_DRAWING = JSON.stringify({
  kind: 'svg',
  markup:
    '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="120"><rect width="100%" height="120" fill="#ff0000"/><circle cx="60" cy="60" r="50" fill="#0000ff"/></svg>'
});

/** The figure box at a 390, 768 and 1440 px window. */
const READER_BOX_WIDTHS = [356, 734, 926] as const;

/** How far a picture's mark may sit from the live mark's, in CSS pixels. */
const MARK_TOLERANCE = 3;

/** A secure origin, which Vega-Lite's pinned libraries need to check their digests. */
const NATIVE_ORIGIN = 'http://record.localhost';

/** A whole native picture records in seconds, and the check after it paints every width twice. */
const NATIVE_FIGURE_TIMEOUT_MS = 120_000;

/** Antialiasing may round a box edge by one CSS pixel. */
const BOX_TOLERANCE = 1;

const KEPT_IMAGE =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="blue"/></svg>'
  );

/*
 * Tests.
 */

test('a completed recorder closes its browser and exits without waiting for its run deadline', async () => {
  const entry = new URL('./recordPage.ts', import.meta.url).href;
  const script = `
    import {chromium} from 'playwright-core';
    import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
    import {recordPage} from ${JSON.stringify(entry)};
    const browser = await chromium.launch({headless: true});
    try {
      const page = await browser.newPage();
      await page.evaluate(name => {
        window[name] = {
          ran: Promise.resolve(),
          finish: async () => ({manifest: {cells: []}, assets: [], stuck: []})
        };
      }, PAGE_RECORDER);
      await recordPage(page, {runTimeoutMs: ${CHILD_RUN_TIMEOUT_MS}});
    } finally {
      await browser.close();
    }
    console.log(JSON.stringify({isConnected: browser.isConnected()}));
  `;

  const {stdout} = await runFile('bun', ['--eval', script], {timeout: EXIT_TIMEOUT_MS});

  expect(JSON.parse(stdout)).toEqual({isConnected: false});
});

test('an unfinished run is captured only after its run deadline', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  await page.evaluate(name => {
    Object.assign(window, {
      [name]: {
        ran: new Promise(() => undefined),
        finish: async () => ({manifest: {cells: []}, assets: [], stuck: ['spin']})
      }
    });
  }, PAGE_RECORDER);

  const started = performance.now();
  await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});

  expect(performance.now() - started).toBeGreaterThanOrEqual(RUN_TIMEOUT_MS);
});

test('records decoded prose image dimensions without replacing the original asset', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  const src =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="blue"/></svg>'
    );
  await page.setContent(`<div data-text-prose><img alt="Original" src="${src}"></div>`);
  await page.evaluate(name => {
    Object.assign(window, {
      [name]: {
        ran: Promise.resolve(),
        finish: async () => ({manifest: {cells: []}, assets: [], stuck: []})
      }
    });
  }, PAGE_RECORDER);
  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});
  expect(record.manifest.images).toEqual([{src, width: 320, height: 180}]);
  expect(await page.locator('img').getAttribute('src')).toBe(src);
});

test('a prose image the recorder may not load is left to readers, and the rest of the page records', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  await page.route(REFUSED_IMAGE, route => route.fulfill({status: 403, body: 'Refused.'}));
  await page.setContent(
    `<div data-text-prose><img alt="Refused" src="${REFUSED_IMAGE}"><img alt="Kept" src="${KEPT_IMAGE}"></div>`
  );
  await page.evaluate(name => {
    Object.assign(window, {
      [name]: {
        ran: Promise.resolve(),
        finish: async () => ({manifest: {cells: []}, assets: [], stuck: []})
      }
    });
  }, PAGE_RECORDER);
  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});
  expect(record.manifest.images).toEqual([{src: KEPT_IMAGE, width: 320, height: 180}]);
});

test('stopping optional pictures preserves completed results and closes only the capture pages', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  const pictures = new AbortController();
  const markup =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100"/></svg>';
  const json = JSON.stringify({kind: 'svg', markup});
  const hash = createHash('sha256').update(json).digest('hex');
  await page.context().route('http://record.example/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/style.css') {
      if (route.request().isNavigationRequest()) {
        pictures.abort();
        return;
      }
      await route.fulfill({contentType: 'text/css', body: 'body{margin:0}'});
      return;
    }
    const body =
      path === '/display.html'
        ? `<body style="margin:0"><style>svg{display:block}</style>${markup}</body>`
        : '<link rel="stylesheet" href="/style.css"><section data-cell="chart"><figure data-pending="false"><iframe title="Figure of cell chart" src="/display.html" style="height:100px;border:0"></iframe></figure></section>';
    await route.fulfill({contentType: 'text/html', body});
  });
  await page.goto('http://record.example/');
  await page.evaluate(
    ({name, hash, json}) => {
      Object.assign(window, {
        [name]: {
          ran: Promise.resolve(),
          finish: async (sizing: unknown) => ({
            manifest: {
              cells: [['chart', {status: 'finished', display: {kind: 'figure', hash}}]],
              sizing
            },
            assets: [[hash, json]],
            stuck: []
          })
        }
      });
    },
    {name: PAGE_RECORDER, hash, json}
  );
  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS, pictureSignal: pictures.signal});
  expect(record).toMatchObject({
    manifest: {
      cells: [['chart', {status: 'finished', display: {kind: 'figure', hash}}]],
      unfinishedOutputs: [],
      sizing: [
        [
          'chart',
          {
            display: [
              {fromWidth: 200, height: 100, slope: 0},
              {fromWidth: 1000, height: 100, slope: 0}
            ]
          }
        ]
      ]
    },
    assets: [[hash, json]],
    stuck: [],
    unsized: []
  });
  expect(page.context().pages()).toEqual([page]);
});

for (const stop of ['cancel', 'timeout'] as const) {
  test(`a ${stop} during a later picture keeps completed pictures and the original run`, async () => {
    const browser = await chromium.launch({headless: true});
    onTestFinished(() => browser.close());
    const context = await browser.newContext();
    const page = await context.newPage();
    const pictures = new AbortController();
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="red"/></svg>';
    const json = JSON.stringify({kind: 'svg', markup});
    const hash = createHash('sha256').update(json).digest('hex');
    const names = ['first', 'slow', 'last'];
    await context.route('http://record.example/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/slow/display.html' && url.searchParams.has('parent')) {
        if (stop === 'cancel') {
          pictures.abort();
        }
        return;
      }
      const file = readPictureSandboxFile(url);
      if (file !== undefined) {
        await route.fulfill(file);
        return;
      }
      await route.fulfill({
        contentType: url.pathname === '/style.css' ? 'text/css' : 'text/html',
        body:
          url.pathname === '/'
            ? `<link rel="stylesheet" href="/style.css">${names.map(name => `<section data-cell="${name}"><figure data-pending="false"><iframe title="Figure of cell ${name}" src="http://record.example/${name}/display.html" style="height:100px;border:0"></iframe></figure></section>`).join('')}`
            : `<body style="margin:0">${markup}</body>`
      });
    });
    await page.goto('http://record.example/');
    await page.evaluate(
      ({name, names, hash, json}) => {
        Object.assign(window, {
          [name]: {
            ran: Promise.resolve(),
            finish: async (sizing: unknown) => ({
              manifest: {
                cells: names.map(name => [name, {status: 'finished', display: {kind: 'figure', hash}}]),
                sizing
              },
              assets: [[hash, json]],
              stuck: []
            })
          }
        });
      },
      {name: PAGE_RECORDER, names, hash, json}
    );
    const record = await recordPage(page, {
      runTimeoutMs: RUN_TIMEOUT_MS,
      pictureSignal: pictures.signal,
      pictureTimeoutMs: STALLED_PICTURE_MS
    });
    const cells = new Map(record.manifest.cells);
    const first = cells.get('first');
    expect(first).toMatchObject({status: 'finished', display: {image: {hash: expect.any(String)}}});
    if (first?.status !== 'finished' || first.display?.kind !== 'figure') {
      throw new Error('The first figure did not finish.');
    }
    const imageHash = first.display.image!.hash;
    const image = await readRecordedFigure(imageHash, new Map(record.assets).get(imageHash)!);
    expect(image.kind).toBe('svg');
    expect(cells.get('slow')).toMatchObject({status: 'finished', display: {hash}});
    expect(cells.get('slow')).not.toHaveProperty('display.image');
    if (stop === 'timeout') {
      expect(cells.get('last')).toMatchObject({display: {image: {hash: expect.any(String)}}});
    }
    expect(record.stuck).toEqual([]);
    expect(record.unsized).toEqual([]);
    expect(context.pages()).toEqual([page]);
  }, 60_000);
}

test('figures capture at most the configured number of pictures at once, and every picture lands in its cell', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  const names = Array.from({length: CONCURRENT_FIGURES}, (_, index) => `figure-${index}`);
  const open = {now: 0, most: 0};
  context.on('page', painter => {
    open.now += 1;
    open.most = Math.max(open.most, open.now);
    painter.once('close', () => {
      open.now -= 1;
    });
  });
  const pictures = await recordFigurePage(page, names, {pictureConcurrency: PICTURE_CONCURRENCY});
  expect(open.most).toBe(PICTURE_CONCURRENCY);
  for (const name of names) {
    expect(pictures.get(name)).toMatchObject({display: {image: {hash: expect.any(String)}}});
  }
}, 60_000);

for (const figure of NATIVE_FIGURES) {
  test(
    `a ${figure.kind} picture takes its live figure's box at every recorded width`,
    async () => {
      const browser = await chromium.launch({headless: true});
      onTestFinished(() => browser.close());
      const context = await browser.newContext({deviceScaleFactor: 2});
      // Vega-Lite draws with its pinned libraries, which the machine's test cache holds.
      await cacheTestAssets({context});
      const page = await context.newPage();
      const json = await readNativeFigure(figure);
      const cell = await recordNativeFigurePage(page, json, figure);
      expect(cell.display.native?.eligibility).toMatchObject({isEligible: true});
      const pictureHash = cell.display.image!.hash;
      const picture = await readRecordedFigure(pictureHash, cell.assets.get(pictureHash)!);
      if (picture.kind !== 'svg') {
        throw new Error('A native picture is an SVG.');
      }
      const {intrinsicWidth, intrinsicHeight} = cell.display.native!.envelope;
      const {data: _data, ...display} = JSON.parse(json) as Record<string, unknown>;
      const viewer = await browser.newPage();
      for (const width of RECORDED_DRAWING_WIDTHS) {
        const live = await paintLiveFigure(page, display, width);
        await viewer.setViewportSize({width: Math.ceil(width), height: 1000});
        const padding = 2 * FIGURE_PADDING;
        const scaled = (Math.min(width - padding, intrinsicWidth) * intrinsicHeight) / intrinsicWidth;
        const height = Math.ceil(padding + scaled);
        const source = `data:image/svg+xml;base64,${Buffer.from(picture.markup).toString('base64')}`;
        await viewer.setContent(
          `<!doctype html><style>body{box-sizing:border-box;margin:0;width:${width}px;height:${height}px;padding:${FIGURE_PADDING}px}img{display:block;max-width:100%;height:auto;margin-inline:auto}</style><img src="${source}">`
        );
        const saved = await viewer.evaluate(async () => {
          const image = document.querySelector('img')!;
          await image.decode();
          const body = document.body.getBoundingClientRect();
          const box = image.getBoundingClientRect();
          return {height: body.height, box: [box.x - body.x, box.y - body.y, box.width, box.height]};
        });
        const differences = [
          Math.abs(saved.height - live.height),
          ...saved.box.map((edge, index) => Math.abs(edge - live.box[index]!))
        ];
        expect(Math.max(...differences), `${width}px: ${JSON.stringify({saved, live})}`).toBeLessThanOrEqual(
          BOX_TOLERANCE
        );
      }
    },
    NATIVE_FIGURE_TIMEOUT_MS
  );
}

test(
  "a figure that isn't native, like the Plotly chart that showed narrow and then stretched, keeps its live size and aspect in a reader's box",
  async () => {
    const browser = await chromium.launch({headless: true});
    onTestFinished(() => browser.close());
    const page = await (await browser.newContext()).newPage();
    const cell = await recordNativeFigurePage(page, RESPONSIVE_DRAWING, {language: 'ts', source: 'chart'});
    const pictureHash = cell.display.image!.hash;
    const picture = await readRecordedFigure(pictureHash, cell.assets.get(pictureHash)!);
    if (picture.kind !== 'svg') {
      throw new Error('A saved picture is an SVG.');
    }
    expect(picture.markup).not.toContain('preserveAspectRatio="none"');
    // The page crops the picture to one capture by its width and height.
    expect(cell.display.image!.widths).toEqual([...READER_BOX_WIDTHS]);
    expect(cell.display.image!.heights).toHaveLength(READER_BOX_WIDTHS.length);
    const {data: _data, ...display} = JSON.parse(RESPONSIVE_DRAWING) as Record<string, unknown>;
    const viewer = await browser.newPage();
    for (const width of READER_BOX_WIDTHS) {
      const live = await paintLiveFigure(page, display, width);
      const liveMark = await readMarkBox(await page.locator('iframe').screenshot(), viewer);
      const savedMark = await readMarkBox(
        await showPicture(viewer, picture.markup, width, live.height),
        viewer
      );
      const differences = savedMark.map((edge, index) => Math.abs(edge - liveMark[index]!));
      expect(
        Math.max(...differences),
        `${width}px: ${JSON.stringify({savedMark, liveMark})}`
      ).toBeLessThanOrEqual(MARK_TOLERANCE);
    }
  },
  NATIVE_FIGURE_TIMEOUT_MS
);

test('a picture concurrency below one is refused rather than capturing nothing', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const page = await (await browser.newContext()).newPage();
  await expect(recordFigurePage(page, ['figure-0'], {pictureConcurrency: 0})).rejects.toThrow(
    'Picture concurrency must be a whole number of at least 1, not 0.'
  );
});

test('a figure under tall code loads its frame and is sized, though its cell already shows its top', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const page = await browser.newPage({viewport: {width: 800, height: 400}});
  await page.setContent(TALL_CELL_PAGE);
  // A finished run, and a figure that mounts its frame as a reader's does, once within 400 px.
  await page.evaluate(name => {
    const figure = document.querySelector('figure')!;
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          observer.disconnect();
          const frame = document.createElement('iframe');
          frame.title = 'Figure of cell tall';
          frame.srcdoc = '<body style="margin: 0"><div style="height: 150px"></div></body>';
          frame.addEventListener('load', () => {
            figure.setAttribute('data-pending', 'false');
          });
          figure.append(frame);
        }
      },
      {root: document, rootMargin: '400px'}
    );
    observer.observe(figure);
    Object.assign(window, {
      [name]: {
        ran: Promise.resolve(),
        finish: async (sizing: unknown) => ({manifest: {cells: [], sizing}, assets: [], stuck: []})
      }
    });
  }, PAGE_RECORDER);

  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});

  expect(record).toMatchObject({
    manifest: {
      sizing: [
        [
          'tall',
          {
            display: [
              {fromWidth: 200, height: 150, slope: 0},
              {fromWidth: 1000, height: 150, slope: 0}
            ]
          }
        ]
      ]
    },
    unsized: []
  });
});

test('an attached figure that never reports a drawing is not mistaken for a ready output', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(
    '<section data-cell="chart"><figure data-pending="true"><iframe title="Figure of cell chart"></iframe></figure></section>'
  );
  await page.evaluate(name => {
    Object.assign(window, {
      [name]: {
        ran: Promise.resolve(),
        finish: async (sizing: unknown) => ({
          manifest: {
            sizing,
            cells: [
              [
                'chart',
                {
                  status: 'finished',
                  exports: [],
                  controls: [],
                  logs: [],
                  omittedLogs: 0,
                  display: {kind: 'figure', hash: '0'.repeat(64)}
                }
              ]
            ]
          },
          assets: [],
          stuck: []
        })
      }
    });
  }, PAGE_RECORDER);
  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});
  expect(record.manifest).toMatchObject({unfinishedOutputs: ['chart'], sizing: []});
  expect(record.unsized).toEqual(['chart']);
}, 40_000);

test(
  'a canvas view records an actual drawing rather than an empty reserved box',
  async () => {
    const browser = await chromium.launch({headless: true});
    onTestFinished(() => browser.close());
    const page = await browser.newPage();
    const record = await recordSketchView(page, () => {
      const context = document.querySelector('canvas')!.getContext('2d')!;
      context.fillStyle = 'red';
      context.fillRect(0, 0, 640, 400);
    });
    const image = record.manifest.cells[0]![1].viewImage!;
    expect(image.description).toBe('Red light');
    expect(await readShownPixel(browser, record, image.hash)).toEqual([255, 0, 0, 255]);
  },
  EXIT_TIMEOUT_MS
);

test(
  'a view that draws again a moment after its width changes, as a Plotly chart fills its grown box, records its final drawing',
  async () => {
    const browser = await chromium.launch({headless: true});
    onTestFinished(() => browser.close());
    const page = await browser.newPage();
    const record = await recordSketchView(page, () => {
      const canvas = document.querySelector('canvas')!;
      const context = canvas.getContext('2d')!;
      new ResizeObserver(() => {
        context.fillStyle = 'blue';
        context.fillRect(0, 0, 640, 400);
        setTimeout(() => {
          context.fillStyle = 'red';
          context.fillRect(0, 0, 640, 400);
        }, 150);
      }).observe(document.body);
    });
    const image = record.manifest.cells[0]![1].viewImage!;
    expect(await readShownPixel(browser, record, image.hash)).toEqual([255, 0, 0, 255]);
  },
  EXIT_TIMEOUT_MS
);

test(
  'a WebGL view records its drawing',
  async () => {
    const browser = await chromium.launch({headless: true});
    onTestFinished(() => browser.close());
    const page = await browser.newPage();
    const record = await recordSketchView(page, drawWebglRed);
    const image = record.manifest.cells[0]![1].viewImage!;
    expect(await readShownPixel(browser, record, image.hash)).toEqual([255, 0, 0, 255]);
  },
  EXIT_TIMEOUT_MS
);

test(
  'a WebGL view whose context the browser dropped, like the PixiJS ring that saved as a broken-image square, records no picture',
  async () => {
    const browser = await chromium.launch({headless: true});
    onTestFinished(() => browser.close());
    const page = await browser.newPage();
    const record = await recordSketchView(page, () => {
      const context = document.querySelector('canvas')!.getContext('webgl')!;
      context.getExtension('WEBGL_lose_context')!.loseContext();
    });
    const [, cell] = record.manifest.cells[0]!;
    expect(cell.viewImage).toBeUndefined();
    // The box still holds its height, where readers see the pending form until the live view draws.
    expect(cell.sizing?.view).toBeDefined();
  },
  EXIT_TIMEOUT_MS
);

test('a canvas that scales until its cap fits as two pieces and a hold, exact at every width', () => {
  // 12 px of padding each side, a 640 by 520 drawing, and a 480 px cap on the canvas.
  const samples = Array.from({length: 101}, (_, index) => {
    const width = 200 + index * 8;
    return {width, height: 24 + (Math.min(width - 24, 480) * 520) / 640};
  });

  const sizing = fitFrameSizing(samples);

  expect(sizing).toHaveLength(3);
  for (const sample of samples) {
    expect(readHeight(sizing, sample.width)).toBe(Math.ceil(sample.height));
  }
  expect(readHeight(sizing, 4000)).toBe(Math.ceil(samples.at(-1)!.height));
});

test('content that wraps steps at each width where a line breaks', () => {
  const samples = Array.from({length: 50}, (_, index) => {
    const width = 200 + index * 4;
    return {width, height: width < 300 ? 120 : 80};
  });

  const sizing = fitFrameSizing(samples);

  expect(readHeight(sizing, 220)).toBe(120);
  expect(readHeight(sizing, 360)).toBe(80);
});

test('a frame that steps more often than a record keeps is fitted loosely, within its limit', () => {
  const samples = Array.from({length: 201}, (_, index) => ({
    width: 200 + index * 4,
    height: 400 - Math.floor(index / 5) * 3
  }));

  const sizing = fitFrameSizing(samples);

  expect(sizing?.length).toBeLessThanOrEqual(16);
  expect(sizing?.at(-1)).toEqual({fromWidth: 1000, height: 280, slope: 0});
});

test('a step steeper than a record keeps is held to its limit, and the next piece starts after it', () => {
  const sizing = fitFrameSizing([
    {width: 200, height: 120},
    {width: 204, height: 120},
    {width: 208, height: 78},
    {width: 212, height: 78}
  ]);

  expect(sizing?.every(piece => Math.abs(piece.slope) <= 10)).toBe(true);
  expect(readHeight(sizing, 204)).toBe(120);
  expect(readHeight(sizing, 208)).toBe(78);
});

test('a sweep measures a straight frame a few dozen times, and finds a line break to the pixel', async () => {
  const straight = vi.fn(async (width: number) => 24 + width * 0.5);
  expect(await sweepWidths(straight)).toHaveLength(51);
  expect(new Set(straight.mock.calls.map(([width]) => width)).size).toBe(straight.mock.calls.length);

  const samples = await sweepWidths(async width => (width < 430 ? 120 : 80));
  const before = samples.findLast(sample => sample.height === 120);
  const after = samples.find(sample => sample.height === 80);
  expect([before?.width, after?.width]).toEqual([429, 430]);
  expect(samples.length).toBeLessThan(70);
});

test('a chart whose legend moves under it below a width reserves its drawn height at every whole width', async () => {
  // A side legend from 520 px on, and below that a legend under the chart, in two columns or one.
  const drawnHeight = (width: number): number => {
    if (width >= 520) {
      return 391;
    }
    return width >= 390 ? 501 : 566;
  };

  const sizing = fitFrameSizing(await sweepWidths(async width => drawnHeight(width)));

  const widths = Array.from({length: 1001}, (_, index) => 200 + index);
  expect(widths.filter(width => readHeight(sizing, width) !== drawnHeight(width))).toEqual([]);
});

test('a held frame reserves the taller side for two widths past each step, and its own height elsewhere', async () => {
  // A legend under the chart below 520 px and beside it from there, and a note that wraps above 700 px.
  const drawnHeight = (width: number): number => {
    const chart = width >= 520 ? 391 : 501;
    return width > 700 ? chart + 20 : chart;
  };

  const sizing = guardSteps(fitFrameSizing(await sweepWidths(async width => drawnHeight(width)))!);

  expect([518, 519, 520, 521, 522, 523].map(width => readHeight(sizing, width))).toEqual([
    501, 501, 501, 501, 391, 391
  ]);
  expect([697, 698, 699, 700, 701, 702].map(width => readHeight(sizing, width))).toEqual([
    391, 391, 411, 411, 411, 411
  ]);
  const farWidths = [200, 400, 516, 600, 690, 800, 1000, 1400];
  expect(farWidths.map(width => readHeight(sizing, width))).toEqual(farWidths.map(drawnHeight));
});

test('steps closer than their guard keep a sizing in order of width', () => {
  const sizing = guardSteps(
    fitFrameSizing([
      {width: 396, height: 300},
      {width: 399, height: 300},
      {width: 400, height: 240},
      {width: 402, height: 240},
      {width: 403, height: 200},
      {width: 410, height: 200}
    ])!
  );

  const widths = sizing.map(piece => piece.fromWidth);
  expect(widths).toEqual(widths.toSorted((first, second) => first - second));
  expect(new Set(widths).size).toBe(widths.length);
  expect([396, 401, 402, 404, 405].map(width => readHeight(sizing, width))).toEqual([
    300, 300, 240, 240, 200
  ]);
});

test('no samples fit nothing, and one holds its height', () => {
  expect(fitFrameSizing([])).toBeUndefined();
  expect(fitFrameSizing([{width: 320, height: 90.2}])).toEqual([{fromWidth: 320, height: 90.2, slope: 0}]);
});

/*
 * Helpers.
 */

/**
 * Records a page with one finished view cell, `sketch`, whose frame holds a 640 by 400 canvas that
 * `draw` paints.
 */
async function recordSketchView(
  page: Page,
  draw: () => void
): Promise<Awaited<ReturnType<typeof recordPage>>> {
  await page.setContent('<iframe title="View of cell sketch" style="width:640px;border:0"></iframe>');
  const frame = page.frames()[1]!;
  await frame.setContent(
    '<body style="margin:0"><canvas data-view aria-label="Red light" width="640" height="400" style="width:100%;height:auto"></canvas></body>'
  );
  await frame.evaluate(draw);
  await page.evaluate(name => {
    Object.assign(window, {
      [name]: {
        ran: Promise.resolve(),
        finish: async (sizing: [string, unknown][]) => ({
          manifest: {
            cells: [
              [
                'sketch',
                {
                  status: 'finished',
                  exports: [],
                  controls: [],
                  logs: [],
                  omittedLogs: 0,
                  sizing: new Map(sizing).get('sketch')
                }
              ]
            ]
          },
          assets: [],
          stuck: []
        })
      }
    });
  }, PAGE_RECORDER);
  return recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});
}

/** Runs in the view's frame: clears its canvas to red with WebGL, kept so a screenshot reads it. */
function drawWebglRed(): void {
  const context = document.querySelector('canvas')!.getContext('webgl', {preserveDrawingBuffer: true})!;
  context.clearColor(1, 0, 0, 1);
  context.clear(context.COLOR_BUFFER_BIT);
}

/** A pixel near the corner of the saved view picture, as a wide window's reader sees it. */
async function readShownPixel(
  browser: Browser,
  record: Awaited<ReturnType<typeof recordPage>>,
  hash: string
): Promise<readonly number[]> {
  const drawing = await readRecordedFigure(hash, new Map(record.assets).get(hash)!);
  if (drawing.kind !== 'svg') {
    throw new Error('The saved view must be an image.');
  }
  // In a box the width of its widest capture.
  const viewer = await browser.newPage();
  const shown = await showPicture(viewer, drawing.markup, READER_BOX_WIDTHS.at(-1)!, 600);
  return viewer.evaluate(
    async source => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return [...context.getImageData(10, 10, 1, 1).data];
    },
    `data:image/png;base64,${shown.toString('base64')}`
  );
}

function readPictureSandboxFile(
  url: URL,
  appOrigin = 'http://record.example'
): {readonly contentType: string; readonly body: Buffer} | undefined {
  if (url.pathname.endsWith('/display.html') && !url.searchParams.has('parent')) {
    return undefined;
  }
  const pathname = url.pathname.replace(/^\/(?:first|slow|last|figure-\d+)/, '');
  const file = readSandboxFile(pathname);
  if (file === undefined) {
    return undefined;
  }
  const body =
    pathname === '/display.html'
      ? fillSandboxConfig(file.content.toString(), {appOrigins: [appOrigin]})
      : file.content;
  return {contentType: file.contentType, body: Buffer.from(body)};
}

/**
 * Records a page whose cells `names` each show one figure, through `readPictureSandboxFile`'s display.
 * @sideEffect Routes `page`'s context and records the page.
 */
async function recordFigurePage(
  page: Page,
  names: readonly string[],
  options: {readonly pictureConcurrency: number}
): Promise<ReadonlyMap<string, unknown>> {
  const markup =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="red"/></svg>';
  const json = JSON.stringify({kind: 'svg', markup});
  const hash = createHash('sha256').update(json).digest('hex');
  await page.context().route('http://record.example/**', async route => {
    const url = new URL(route.request().url());
    const file = readPictureSandboxFile(url);
    if (file !== undefined) {
      await route.fulfill(file);
      return;
    }
    await route.fulfill({
      contentType: url.pathname === '/style.css' ? 'text/css' : 'text/html',
      body:
        url.pathname === '/'
          ? `<link rel="stylesheet" href="/style.css">${names.map(name => `<section data-cell="${name}"><figure data-pending="false"><iframe title="Figure of cell ${name}" src="http://record.example/${name}/display.html" style="height:100px;border:0"></iframe></figure></section>`).join('')}`
          : `<body style="margin:0">${markup}</body>`
    });
  });
  await page.goto('http://record.example/');
  await page.evaluate(
    ({name, names, hash, json}) => {
      Object.assign(window, {
        [name]: {
          ran: Promise.resolve(),
          finish: async (sizing: unknown) => ({
            manifest: {
              cells: names.map(name => [name, {status: 'finished', display: {kind: 'figure', hash}}]),
              sizing
            },
            assets: [[hash, json]],
            stuck: []
          })
        }
      });
    },
    {name: PAGE_RECORDER, names, hash, json}
  );
  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS, ...options});
  return new Map(record.manifest.cells);
}

/** The library figure `figure` names, as its file's text, with a Vega-Lite spec's own width. */
async function readNativeFigure(figure: (typeof NATIVE_FIGURES)[number]): Promise<string> {
  const json = await readLibraryRecordedFigure('examples', figure.record, figure.hash);
  if (json === undefined) {
    throw new Error(`The library has no figure ${figure.hash}.`);
  }
  if ('replace' in figure) {
    return json.replaceAll(...figure.replace);
  }
  if (!('specWidth' in figure)) {
    return json;
  }
  const drawing = JSON.parse(json) as {specJson: string};
  const spec = {...JSON.parse(drawing.specJson), width: figure.specWidth};
  return JSON.stringify({...drawing, specJson: JSON.stringify(spec)});
}

/**
 * Records a page whose one cell shows `json` in the real display frame, with `figure`'s source admitted.
 * @sideEffect Routes `page`'s context and records the page.
 */
async function recordNativeFigurePage(
  page: Page,
  json: string,
  figure: {readonly language: string; readonly source: string}
): Promise<{
  readonly display: {
    readonly image?: {
      readonly hash: string;
      readonly widths?: readonly number[];
      readonly heights?: readonly number[];
    };
    readonly native?: {
      readonly eligibility: {readonly isEligible: boolean};
      readonly envelope: {readonly intrinsicWidth: number; readonly intrinsicHeight: number};
    };
  };
  readonly assets: ReadonlyMap<string, string>;
}> {
  const hash = createHash('sha256').update(json).digest('hex');
  await page.context().route(`${NATIVE_ORIGIN}/**`, async route => {
    const url = new URL(route.request().url());
    const file = readPictureSandboxFile(url, NATIVE_ORIGIN);
    if (file !== undefined) {
      await route.fulfill(file);
      return;
    }
    await route.fulfill({
      contentType: url.pathname === '/style.css' ? 'text/css' : 'text/html',
      body:
        url.pathname === '/'
          ? `<link rel="stylesheet" href="/style.css"><section data-cell="chart"><figure data-pending="false"><iframe title="Figure of cell chart" src="${NATIVE_ORIGIN}/display.html" style="height:100px;border:0"></iframe></figure></section>`
          : '<body style="margin:0"></body>'
    });
  });
  await page.goto(`${NATIVE_ORIGIN}/`);
  await page.evaluate(
    ({name, hash, json, figure}) => {
      Object.assign(window, {
        [name]: {
          ran: Promise.resolve(),
          pictureSource: {
            hasImports: false,
            cells: [{name: 'chart', language: figure.language, source: figure.source}]
          },
          finish: async (sizing: unknown) => ({
            manifest: {cells: [['chart', {status: 'finished', display: {kind: 'figure', hash}}]], sizing},
            assets: [[hash, json]],
            stuck: []
          })
        }
      });
    },
    {name: PAGE_RECORDER, hash, json, figure}
  );
  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});
  const [, cell] = record.manifest.cells[0] as unknown as [string, {display: never}];
  return {display: cell.display, assets: new Map(record.assets)};
}

/**
 * The live figure's height and drawing box, painted fresh at `width` in the real display frame.
 * @sideEffect Replaces `page`'s document.
 */
async function paintLiveFigure(
  page: Page,
  display: Record<string, unknown>,
  width: number
): Promise<{readonly height: number; readonly box: readonly number[]}> {
  await page.setViewportSize({width: Math.ceil(width), height: 1000});
  await page.goto(`${NATIVE_ORIGIN}/style.css`);
  const height = await page.evaluate(
    ({display, width, channel, origin}) =>
      new Promise<number>((resolve, reject) => {
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
        frame.style.cssText = `display:block;border:0;width:${width}px`;
        window.addEventListener('message', event => {
          const message = event.data as Record<string, unknown>;
          if (message.type === 'display-failed') {
            reject(new Error('The live figure failed.'));
          }
          const isSettled = message.width === frame.clientWidth && message.isPending !== true;
          if (message.type === 'view-size' && isSettled) {
            frame.style.height = `${message.height as number}px`;
            resolve(message.height as number);
          }
        });
        frame.onload = () =>
          frame.contentWindow?.postMessage({channel, type: 'show-display', display, theme: 'light'}, '*');
        frame.src = `${origin}/display.html?parent=${encodeURIComponent(origin)}&theme=light`;
        document.body.append(frame);
      }),
    {display, width, channel: RUNTIME_CHANNEL, origin: NATIVE_ORIGIN}
  );
  const frame = page.mainFrame().childFrames()[0]!;
  const box = await frame.evaluate(async () => {
    await document.fonts.ready;
    const body = document.body.getBoundingClientRect();
    const drawing = document.querySelector('[data-display] svg')!.getBoundingClientRect();
    return [drawing.x - body.x, drawing.y - body.y, drawing.width, drawing.height];
  });
  return {height, box};
}

/** A sizing's height at `width`, rounded up to a whole pixel as the page's styles round it. */
function readHeight(sizing: FrameSizing | undefined, width: number): number | undefined {
  const piece = sizing?.findLast((candidate, index) => index === 0 || candidate.fromWidth <= width);
  return piece === undefined ? undefined : Math.ceil(piece.height + piece.slope * (width - piece.fromWidth));
}

/**
 * A screenshot of `markup` as a reader's figure box shows a saved picture: an image stretched over a box
 * `width` by `height` px, fitted without distortion.
 * @sideEffect Replaces `viewer`'s document.
 */
async function showPicture(viewer: Page, markup: string, width: number, height: number): Promise<Buffer> {
  const capture = READER_BOX_WIDTHS.indexOf(width as (typeof READER_BOX_WIDTHS)[number]);
  if (capture === -1) {
    throw new Error(
      `A reader's box shows a capture only at ${READER_BOX_WIDTHS.join(', ')} px, not ${width}.`
    );
  }
  await viewer.setViewportSize({width, height});
  const source = `data:image/svg+xml;base64,${Buffer.from(markup).toString('base64')}`;
  const x = READER_BOX_WIDTHS.slice(0, capture).reduce((sum, before) => sum + before, 0);
  // The page's crop: the strip at its own scale, moved so the box's capture sits at its top left.
  await viewer.setContent(
    `<!doctype html><style>body{margin:0}div{position:relative;overflow:hidden;width:${width}px;height:${height}px}img{position:absolute;top:0;left:${-x}px;max-width:none}</style><div><img src="${source}"></div>`
  );
  await viewer.evaluate(() => document.querySelector('img')!.decode());
  return viewer.screenshot();
}

/**
 * The blue mark's box in a screenshot as [x, y, width, height], or none when it shows no blue.
 * @sideEffect Replaces `viewer`'s document.
 */
async function readMarkBox(png: Buffer, viewer: Page): Promise<readonly number[]> {
  await viewer.setContent('<!doctype html>');
  return viewer.evaluate(
    async source => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const {data} = context.getImageData(0, 0, image.width, image.height);
      const box = {left: Infinity, top: Infinity, right: -1, bottom: -1};
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 2]! > 200 && data[index]! < 60 && data[index + 1]! < 60) {
          const x = (index / 4) % image.width;
          const y = Math.floor(index / 4 / image.width);
          box.left = Math.min(box.left, x);
          box.top = Math.min(box.top, y);
          box.right = Math.max(box.right, x);
          box.bottom = Math.max(box.bottom, y);
        }
      }
      return box.right < 0 ? [] : [box.left, box.top, box.right - box.left + 1, box.bottom - box.top + 1];
    },
    `data:image/png;base64,${png.toString('base64')}`
  );
}
