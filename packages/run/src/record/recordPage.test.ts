import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import {chromium} from 'playwright-core';
import {expect, onTestFinished, test, vi} from 'vite-plus/test';

import {fitFrameSizing, leaveOutRunningCells, recordPage, sweepWidths} from '#/record/recordPage.ts';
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
          finish: async () => ({manifest: {}, assets: [], stuck: []})
        };
      }, PAGE_RECORDER);
      const record = await recordPage(page, {runTimeoutMs: ${CHILD_RUN_TIMEOUT_MS}});
      console.log(JSON.stringify(record));
    } finally {
      await browser.close();
    }
  `;

  const {stdout} = await runFile(
    process.execPath,
    ['--experimental-strip-types', '--input-type=module', '--eval', script],
    {timeout: EXIT_TIMEOUT_MS}
  );

  expect(JSON.parse(stdout)).toEqual({manifest: {unfinishedOutputs: []}, assets: [], stuck: [], unsized: []});
});

test('a run still going at its timeout is recorded as it stands, and passes on which cells were stuck', async () => {
  const browser = await chromium.launch({headless: true});
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  // A page whose run never ends, which answers what it was asked once it is finished.
  await page.evaluate(name => {
    const asked = {leftOut: 0};
    Object.assign(window, {
      [name]: {
        ran: new Promise(() => undefined),
        leaveOutRunning: () => {
          asked.leftOut += 1;
        },
        finish: async (sizing: unknown) => ({
          manifest: {sizing, leftOut: asked.leftOut},
          assets: [],
          stuck: ['spin']
        })
      }
    });
  }, PAGE_RECORDER);

  await leaveOutRunningCells(page);
  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});

  expect(record).toEqual({
    manifest: {sizing: [], leftOut: 1, unfinishedOutputs: []},
    assets: [],
    stuck: ['spin'],
    unsized: []
  });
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
        finish: async (sizing: unknown) => ({manifest: {sizing}, assets: [], stuck: []})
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
        finish: async (sizing: unknown) => ({manifest: {sizing}, assets: [], stuck: []})
      }
    });
  }, PAGE_RECORDER);
  const record = await recordPage(page, {runTimeoutMs: RUN_TIMEOUT_MS});
  expect(record.manifest).toMatchObject({unfinishedOutputs: ['chart'], sizing: []});
  expect(record.unsized).toEqual(['chart']);
}, 40_000);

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

test('a sweep measures a straight frame a few dozen times, and finds a line break to within 4 px', async () => {
  const straight = vi.fn(async (width: number) => 24 + width * 0.5);
  expect(await sweepWidths(straight)).toHaveLength(51);
  expect(new Set(straight.mock.calls.map(([width]) => width)).size).toBe(straight.mock.calls.length);

  const samples = await sweepWidths(async width => (width < 430 ? 120 : 80));
  const before = samples.findLast(sample => sample.height === 120);
  const after = samples.find(sample => sample.height === 80);
  expect([before?.width, after?.width]).toEqual([428, 432]);
  expect(samples.length).toBeLessThan(70);
});

test('no samples fit nothing, and one holds its height', () => {
  expect(fitFrameSizing([])).toBeUndefined();
  expect(fitFrameSizing([{width: 320, height: 90.2}])).toEqual([{fromWidth: 320, height: 90.2, slope: 0}]);
});

/*
 * Helpers.
 */

/** A sizing's height at `width`, rounded up to a whole pixel as the page's styles round it. */
function readHeight(sizing: FrameSizing | undefined, width: number): number | undefined {
  const piece = sizing?.findLast((candidate, index) => index === 0 || candidate.fromWidth <= width);
  return piece === undefined ? undefined : Math.ceil(piece.height + piece.slope * (width - piece.fromWidth));
}
