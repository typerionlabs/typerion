import {writeFile} from 'node:fs/promises';

import type {Page} from '@playwright/test';

import {openNotebookText, waitForStillPage} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

/**
 * What the answer reads: a gesture's answer `containing` a text, or the check line settled on a
 * `sentence`, its pattern matching the whole line so a check still on its way never counts.
 */
type Answer =
  | {readonly kind: 'containing'; readonly text: string}
  | {readonly kind: 'sentence'; readonly pattern: string};

type Observation = {
  readonly event: 'input' | 'keydown' | 'mousemove';
  readonly key?: string;
  readonly source: string;
  readonly selector: string;
  readonly answer: Answer;
  readonly activeParameter?: string;
  readonly diagnosticName?: string;
};

type TaskStats = {count: number; totalMs: number; longestMs: number};
type TaskState = {
  observer: PerformanceObserver;
  stats: TaskStats;
  collect: (entries: readonly PerformanceEntry[]) => void;
};
type ShiftEntry = PerformanceEntry & {
  value: number;
  hadRecentInput: boolean;
  sources: readonly {node: Node | null}[];
};
type ShiftStats = {count: number; included: number; value: number};
type ShiftState = {
  observer: PerformanceObserver;
  stats: ShiftStats;
  collect: (entries: readonly PerformanceEntry[]) => void;
};
type MeasurementWindow = Window & {taskSample?: TaskState; shiftSample?: ShiftState};

/*
 * Constants.
 */

const CELL_COUNT = 500;
const OPEN_MS = 15_000;
const WARM_CHECK_MS = 1000;
const WARM_HOVER_MS = 150;
const MEMBER_MS = 300;
const SIGNATURE_MS = 300;
const ANSWER_READY_MS = 10_000;
const TEST_READY_MS = 120_000;
const SOURCE_SELECTOR = '.cm-content[aria-label="Source of cell cell-0"]';
const CLEAN_LINE: Answer = {kind: 'sentence', pattern: String.raw`^No type errors · \d+ ms$`};
const ERROR_LINE: Answer = {kind: 'sentence', pattern: String.raw`^1 type error · \d+ ms$`};
const HOVER_SELECTOR = '.cm-tooltip-hover .cm-typerion-docs';
const MEMBER_SELECTOR = '.cm-tooltip-autocomplete .cm-completionLabel';
const SIGNATURE_SELECTOR = '.cm-typerion-signature';

const WARMUP_PROPERTY = 'warmupOnly';
const SECOND_PROPERTY = 'secondOnly';

const CHECK_EDITS = [
  {source: makeProbeSource(1, 1), status: CLEAN_LINE, diagnosticName: undefined},
  {source: makeDiagnosticSource(2, SECOND_PROPERTY), status: ERROR_LINE, diagnosticName: SECOND_PROPERTY},
  {source: makeProbeSource(2, 2), status: CLEAN_LINE, diagnosticName: undefined}
] as const;
const FINAL_SOURCE = CHECK_EDITS[2].source;
const NOTEBOOK = makeNotebook();

const LOAD_TASK_MS = 1600;
const TYPING_TASK_MS = 200;
const TYPING_CELL = 'cell-496';
const TYPED_KEYS = ' // typed';
const SCROLL_STEPS = 20;
const SCROLL_STEP_PX = 700;
/** Starting all cells must leave the scroll observation its own readiness window. */
const SCROLL_TEST_MS = TEST_READY_MS * 2;

const ROUTE_CHUNK_PATTERN = /\/assets\/.*\.js$/;
const RELOAD_KEY_PREFIX = 'tanstack_router_reload';

/*
 * Tests.
 */

// Gesture latency is the contract here. Work counts cannot detect a stalled answer.
test(
  '500 mixed cells answer checks and language gestures within their budgets',
  {tag: '@timing'},
  async ({page}, testInfo) => {
    test.setTimeout(TEST_READY_MS);
    const timings: Record<string, number | readonly number[]> = {};
    try {
      const openedAt = Date.now();
      await openNotebookText(page, 'large-notebook.typerion.md', NOTEBOOK);
      await expect(
        page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
      ).toBeVisible({
        timeout: OPEN_MS
      });
      timings.openMs = Date.now() - openedAt;
      expect(timings.openMs).toBeLessThan(OPEN_MS);
      await expect(page.getByRole('article', {name: /^Cell cell-\d+$/})).toHaveCount(CELL_COUNT);

      const warmupSource = makeDiagnosticSource(1, WARMUP_PROPERTY);
      timings.checkWarmupMs = await measureEdit(page, warmupSource, ERROR_LINE, WARMUP_PROPERTY);
      const warmChecks: number[] = [];
      timings.warmChecksMs = warmChecks;
      for (const {source, status, diagnosticName} of CHECK_EDITS) {
        const elapsedMs = await measureEdit(page, source, status, diagnosticName);
        warmChecks.push(elapsedMs);
        expect(elapsedMs).toBeLessThanOrEqual(WARM_CHECK_MS);
      }

      const coldPoint = await pointOf(page, 'value0');
      const warmPoint = await pointOf(page, 'unit');
      await page.mouse.move(2, 2);
      await expect(page.locator('.cm-tooltip-hover')).toHaveCount(0);
      await page.waitForFunction(
        () => performance.now() >= Number(document.documentElement.getAttribute('data-hover-warm-until') ?? 0)
      );
      timings.coldHoverMs = await measure(
        page,
        {
          event: 'mousemove',
          source: FINAL_SOURCE,
          selector: HOVER_SELECTOR,
          answer: {kind: 'containing', text: 'const value0: 2'}
        },
        () => page.mouse.move(coldPoint.x, coldPoint.y)
      );
      await expect(page.locator(HOVER_SELECTOR)).toContainText('Shared number for the large notebook.');
      timings.warmHoverMs = await measure(
        page,
        {
          event: 'mousemove',
          source: FINAL_SOURCE,
          selector: HOVER_SELECTOR,
          answer: {kind: 'containing', text: 'const unit:'}
        },
        () => page.mouse.move(warmPoint.x, warmPoint.y)
      );
      await expect(page.locator(HOVER_SELECTOR)).toContainText('Names the large notebook');
      expect(timings.warmHoverMs).toBeLessThan(WARM_HOVER_MS);
      expect(timings.warmHoverMs).toBeLessThan(timings.coldHoverMs);

      timings.memberWarmupMs = await measureKey(page, 'Number', '.', MEMBER_SELECTOR, 'isFinite');
      timings.memberMs = await measureKey(page, 'Math', '.', MEMBER_SELECTOR, 'max');
      expect(timings.memberMs).toBeLessThanOrEqual(MEMBER_MS);

      timings.signatureWarmupMs = await measureKey(
        page,
        'Math.round',
        '(',
        SIGNATURE_SELECTOR,
        'round(',
        'x: number'
      );
      timings.signatureMs = await measureKey(page, 'Math.pow', '(', SIGNATURE_SELECTOR, 'pow(', 'x: number');
      expect(timings.signatureMs).toBeLessThanOrEqual(SIGNATURE_MS);
      await page.screenshot({path: testInfo.outputPath('language-answers.png')});
    } finally {
      const reportPath = testInfo.outputPath('language-budgets.json');
      await writeFile(
        reportPath,
        JSON.stringify(
          {
            conditions: {
              cells: CELL_COUNT,
              mix: '125 each TypeScript, Python, R and Markdown',
              project: testInfo.project.name,
              browser: testInfo.project.use.browserName ?? 'chromium',
              context: 'fresh per-test Playwright context',
              app: 'production build through Vite preview, without dev dependency warming',
              cpuThrottle: 'none',
              warmup: 'one actual gesture per measured operation',
              cache: 'normal runner defaults, not isolated and not directly prewarmed',
              coldHover: 'expired pointer warm window, not cold compiler or CDN',
              clock: 'opening uses one host clock; native gestures and matching DOM use one page clock'
            },
            timings
          },
          undefined,
          2
        )
      );
      await testInfo.attach('large-notebook-budgets', {
        path: reportPath,
        contentType: 'application/json'
      });
    }
  }
);

// Main-thread task duration measures visible freezes, independently of the amount of completed work.
test(
  'maximum-count: PoC 500 mixed cells retain keys within main-thread task budgets',
  {tag: '@timing'},
  async ({page}, testInfo) => {
    test.setTimeout(TEST_READY_MS);
    const observations: {loading?: TaskStats; typing?: TaskStats} = {};
    try {
      await watchLongTasks(page);
      await openNotebookText(page, 'large-notebook.typerion.md', NOTEBOOK);
      await expect(
        page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
      ).toBeVisible({
        timeout: TEST_READY_MS
      });
      await expect(page.getByRole('article')).toHaveCount(CELL_COUNT);
      observations.loading = await readLongTasks(page, 'snapshot');
      expect(observations.loading.longestMs).toBeLessThan(LOAD_TASK_MS);

      await readLongTasks(page, 'reset');
      await page.getByRole('article', {name: `Cell ${TYPING_CELL}`, exact: true}).scrollIntoViewIfNeeded();
      const editor = page.locator(`.cm-content[aria-label="Source of cell ${TYPING_CELL}"]`);
      await editor.click();
      await page.keyboard.press('ControlOrMeta+End');
      await page.keyboard.type(TYPED_KEYS);
      await expect(editor).toHaveText(`export const value496 = 496;${TYPED_KEYS}`);
      observations.typing = await readLongTasks(page, 'snapshot');
      expect(observations.typing.longestMs).toBeLessThan(TYPING_TASK_MS);
    } finally {
      try {
        await disposeMeasurements(page);
      } finally {
        await writeFile(
          testInfo.outputPath('maximum-count-long-tasks.json'),
          JSON.stringify(
            {
              conditions: measurementConditions(page),
              windows: {
                loading: 'navigation through first displayed clean check',
                typing: 'deep-cell scroll and editor creation through retained native keys'
              },
              observations
            },
            undefined,
            2
          )
        );
      }
    }
  }
);

test('maximum-count: PoC 500 TypeScript cells scroll without filtered layout shifts', async ({
  page
}, testInfo) => {
  test.setTimeout(SCROLL_TEST_MS);
  const observations: {lastRun?: string; wheelMs?: number; shifts?: ShiftStats} = {};
  try {
    await openNotebookText(page, 'scroll-notebook.typerion.md', makeScrollNotebook());
    const last = page.getByRole('article', {name: `Cell ts-${CELL_COUNT - 1}`, exact: true});
    const status = last.getByRole('status').first();
    await expect(status).toHaveAttribute('title', /^Ran in /, {timeout: TEST_READY_MS});
    observations.lastRun = (await status.getAttribute('title')) ?? undefined;
    await expect(page.getByRole('article')).toHaveCount(CELL_COUNT);

    const first = page.getByRole('article', {name: 'Cell ts-0', exact: true});
    await first.hover();
    const before = await first.evaluate(cell => cell.getBoundingClientRect().top);
    await watchLayoutShifts(page);
    const startedAt = Date.now();
    for (let step = 0; step < SCROLL_STEPS; step += 1) {
      await page.mouse.wheel(0, SCROLL_STEP_PX);
      await waitForStillPage(page);
    }
    observations.wheelMs = Date.now() - startedAt;
    expect(await first.evaluate(cell => cell.getBoundingClientRect().top)).toBeLessThan(before);
    observations.shifts = await readLayoutShifts(page);
    expect(observations.shifts.value).toBe(0);
  } finally {
    try {
      await disposeMeasurements(page);
    } finally {
      await writeFile(
        testInfo.outputPath('maximum-count-scroll.json'),
        JSON.stringify(
          {
            conditions: {
              ...measurementConditions(page),
              workload: '500 distinct TypeScript cells after the last real run'
            },
            wheel: {steps: SCROLL_STEPS, pixels: SCROLL_STEP_PX, waitsFor: 'scrollend'},
            observations
          },
          undefined,
          2
        )
      );
    }
  }
});

test('an unloaded route chunk removed by a deploy reloads the opening page exactly once', async ({page}) => {
  const documents = {paths: [] as readonly string[]};
  const missingChunks = new Set<string>();
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      documents.paths = [...documents.paths, new URL(request.url()).pathname];
    }
  });
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('button', {name: 'New notebook'})).toBeEnabled();
  const card = page.getByRole('main').getByRole('link').first();
  const href = await card.getAttribute('href');
  if (href === null) {
    throw new Error('The library card has no destination.');
  }
  const destination = new URL(href, page.url()).pathname;
  await page.route(ROUTE_CHUNK_PATTERN, async route => {
    missingChunks.add(route.request().url());
    await route.fulfill({status: 404, body: ''});
  });
  await card.click();

  await expect.poll(() => documents.paths).toEqual(['/', destination]);
  await expect
    .poll(() =>
      page
        .evaluate(
          prefix => Object.keys(sessionStorage).filter(key => key.startsWith(prefix)),
          RELOAD_KEY_PREFIX
        )
        .catch(() => undefined)
    )
    .toHaveLength(1);
  expect(missingChunks.size).toBeGreaterThan(0);
});

/*
 * Helpers.
 */

function makeProbeSource(type: number, value: number): string {
  return `/** Shared number for the large notebook. */
export const value0: ${type} = ${value};
/** Names the large notebook's readings. */
export const unit = 'rows';`;
}

function makeDiagnosticSource(type: number, property: string): string {
  return `${makeProbeSource(type, type)}\n({}).${property};`;
}

function makeNotebook(): string {
  const cells = Array.from({length: CELL_COUNT}, (_, index) => {
    const name = `cell-${index}`;
    switch (index % 4) {
      case 0: {
        const source = index === 0 ? makeProbeSource(0, 0) : `export const value${index} = ${index};`;
        return `\`\`\`ts {#${name}}\n${source}\n\`\`\``;
      }
      case 1: {
        return `\`\`\`py {#${name}}\nvalue_${index} = ${index}\n\`\`\``;
      }
      case 2: {
        return `\`\`\`r {#${name}}\nvalue_${index} <- ${index}\n\`\`\``;
      }
      default: {
        return `<!-- cell ${name} -->\nCell ${index}, in words.`;
      }
    }
  });
  return `---\ntyperion: 1\ntitle: Large notebook\nsummary: Language features and checks in 500 mixed cells.\n---\n\n${cells.join('\n\n')}\n`;
}

/** @sideEffect Replaces the target cell through its real editable surface. */
async function replaceSource(page: Page, source: string): Promise<void> {
  await page.locator(SOURCE_SELECTOR).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
}

/**
 * Alternating real diagnostic and clean outcomes exclude the previous check's summary.
 * @sideEffect Edits the cell.
 */
async function measureEdit(
  page: Page,
  source: string,
  status: Answer,
  diagnosticName: string | undefined
): Promise<number> {
  await page.locator(SOURCE_SELECTOR).click();
  await page.keyboard.press('ControlOrMeta+A');
  return measure(
    page,
    {
      event: 'input',
      source,
      selector: 'p[role="status"] > [aria-hidden="true"]',
      answer: status,
      diagnosticName
    },
    () => page.keyboard.insertText(source)
  );
}

/** @sideEffect Types the final trigger after dismissing the previous, differently named answer. */
async function measureKey(
  page: Page,
  prefix: string,
  key: '.' | '(',
  selector: string,
  text: string,
  activeParameter?: string
): Promise<number> {
  const source = `${FINAL_SOURCE}\n${prefix}`;
  await page.keyboard.press('Escape');
  await replaceSource(page, source);
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.press('Escape');
  await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  await expect(page.locator(SIGNATURE_SELECTOR)).toHaveCount(0);
  const triggeredSource = key === '(' ? `${source}()` : `${source}.`;
  return measure(
    page,
    {
      event: 'keydown',
      key,
      source: triggeredSource,
      selector,
      answer: {kind: 'containing', text},
      activeParameter
    },
    () => page.keyboard.type(key)
  );
}

/** @sideEffect Locates an actual visible identifier without moving the pointer onto it. */
async function pointOf(page: Page, word: string): Promise<{x: number; y: number}> {
  return page.locator(SOURCE_SELECTOR).evaluate((editor, text) => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const index = node.textContent?.indexOf(text) ?? -1;
      if (index < 0) {
        continue;
      }
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + text.length);
      const box = range.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) {
        return {x: box.left + box.width / 2, y: box.top + box.height / 2};
      }
    }
    throw new Error(`The visible identifier ${text} was not found.`);
  }, word);
}

/**
 * @sideEffect Observes one native event through the matching
 * source version and visible answer, then removes both observers.
 */
async function measure(page: Page, observation: Observation, gesture: () => Promise<void>): Promise<number> {
  const watch = await page.evaluateHandle(
    ({request, sourceSelector}) => {
      const editor = document.querySelector(sourceSelector);
      if (editor === null) {
        throw new Error('The large notebook target editor is missing.');
      }
      const sourceLines = editor.getElementsByClassName('cm-line');
      const cell = editor.closest('article');
      if (cell === null) {
        throw new Error('The large notebook target cell is missing.');
      }
      const matchesSource = (): boolean => {
        const source = Array.from(sourceLines, line => line.textContent).join('\n');
        if (source !== request.source) {
          return false;
        }
        if (request.diagnosticName === undefined) {
          return true;
        }
        return (
          cell.querySelector('[aria-label="Type errors"]')?.textContent?.includes(request.diagnosticName) ===
          true
        );
      };
      const matchesAnswer = (answer: Element): boolean => {
        const text = answer.textContent ?? '';
        const reads =
          request.answer.kind === 'containing'
            ? text.includes(request.answer.text)
            : new RegExp(request.answer.pattern, 'u').test(text);
        if (!reads) {
          return false;
        }
        if (answer.getClientRects().length === 0) {
          return false;
        }
        if (getComputedStyle(answer).visibility !== 'visible') {
          return false;
        }
        return (
          request.activeParameter === undefined ||
          answer.querySelector('.cm-typerion-active-parameter')?.textContent === request.activeParameter
        );
      };
      const state: {startedAt?: number; elapsedMs?: number; dispose: () => void} = {dispose};
      const observer = new MutationObserver(check);
      function dispose(): void {
        document.removeEventListener(request.event, begin, {capture: true});
        observer.disconnect();
      }
      function begin(event: Event): void {
        if (request.key !== undefined && (!(event instanceof KeyboardEvent) || event.key !== request.key)) {
          return;
        }
        state.startedAt ??= performance.now();
        check();
      }
      function check(): void {
        if (state.startedAt === undefined || state.elapsedMs !== undefined) {
          return;
        }
        if (!matchesSource()) {
          return;
        }
        for (const answer of document.querySelectorAll(request.selector)) {
          if (!matchesAnswer(answer)) {
            continue;
          }
          state.elapsedMs = performance.now() - state.startedAt;
          dispose();
          return;
        }
      }
      document.addEventListener(request.event, begin, {capture: true});
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'hidden', 'aria-hidden']
      });
      return state;
    },
    {request: observation, sourceSelector: SOURCE_SELECTOR}
  );
  try {
    await gesture();
    await page.waitForFunction(state => state.elapsedMs !== undefined, watch, {timeout: ANSWER_READY_MS});
    return await watch.evaluate(state => {
      if (state.elapsedMs === undefined) {
        throw new Error('The requested language answer was not observed.');
      }
      return state.elapsedMs;
    });
  } finally {
    await watch.evaluate(state => state.dispose());
    await watch.dispose();
  }
}

function makeScrollNotebook(): string {
  const cells = Array.from(
    {length: CELL_COUNT},
    (_, index) =>
      `\`\`\`ts {#ts-${index}}\nexport const value${index} = ${index};\nexport const twice${index} = value${index} * 2;\n\`\`\``
  );
  return `---\ntyperion: 1\ntitle: TypeScript\nsummary: 500 TypeScript cells.\n---\n\n${cells.join('\n\n')}\n`;
}

/** @sideEffect Reads the active browser's measurement conditions. */
function measurementConditions(page: Page): Record<string, string | number> {
  const browser = page.context().browser();
  if (browser === null) {
    throw new Error('The measurement browser is missing.');
  }
  return {
    cells: CELL_COUNT,
    workload: 'PoC publication-limit workload, not a new core authoring limit',
    engine: browser.browserType().name(),
    engineVersion: browser.version(),
    app: 'production build through Vite preview',
    context: 'fresh Playwright context',
    cpu: 'unthrottled',
    cache: 'normal runner defaults, no isolation or direct prewarming'
  };
}

/** @sideEffect Installs a test-owned main-thread observer before navigation. */
async function watchLongTasks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      return;
    }
    const state: TaskState = {
      stats: {count: 0, totalMs: 0, longestMs: 0},
      observer: new PerformanceObserver(entries => state.collect(entries.getEntries())),
      collect: entries => {
        for (const entry of entries) {
          state.stats.count += 1;
          state.stats.totalMs += entry.duration;
          state.stats.longestMs = Math.max(state.stats.longestMs, entry.duration);
        }
      }
    };
    state.observer.observe({type: 'longtask', buffered: true});
    (window as MeasurementWindow).taskSample = state;
  });
}

/** @sideEffect Drains pending native entries and optionally resets the typing window. */
async function readLongTasks(page: Page, mode: 'snapshot' | 'reset'): Promise<TaskStats> {
  return page.evaluate(action => {
    const state = (window as MeasurementWindow).taskSample;
    if (state === undefined) {
      throw new Error('Long Tasks observation is unsupported or missing. No zero measurement is available.');
    }
    state.collect(state.observer.takeRecords());
    const snapshot = {...state.stats};
    if (action === 'reset') {
      state.stats = {count: 0, totalMs: 0, longestMs: 0};
    }
    return snapshot;
  }, mode);
}

/** @sideEffect Observes only shifts after the last TypeScript run. */
async function watchLayoutShifts(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (!PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
      throw new Error('Layout shift observation is unsupported. No zero measurement is available.');
    }
    const state: ShiftState = {
      stats: {count: 0, included: 0, value: 0},
      observer: new PerformanceObserver(entries => state.collect(entries.getEntries())),
      collect: entries => {
        for (const entry of entries as readonly ShiftEntry[]) {
          state.stats.count += 1;
          const isGutterOnly = entry.sources.every(
            source => source.node instanceof Element && source.node.closest('.cm-gutters') !== null
          );
          if (!entry.hadRecentInput && !isGutterOnly) {
            state.stats.included += 1;
            state.stats.value += entry.value;
          }
        }
      }
    };
    state.observer.observe({type: 'layout-shift'});
    (window as MeasurementWindow).shiftSample = state;
  });
}

/** @sideEffect Drains queued layout-shift observations. */
async function readLayoutShifts(page: Page): Promise<ShiftStats> {
  return page.evaluate(() => {
    const state = (window as MeasurementWindow).shiftSample;
    if (state === undefined) {
      throw new Error('The layout shift observer is missing.');
    }
    state.collect(state.observer.takeRecords());
    return {...state.stats};
  });
}

/** @sideEffect Disconnects both test-owned observers. */
async function disposeMeasurements(page: Page): Promise<void> {
  if (page.isClosed()) {
    return;
  }
  await page.evaluate(() => {
    const browser = window as MeasurementWindow;
    browser.taskSample?.observer.disconnect();
    browser.shiftSample?.observer.disconnect();
    delete browser.taskSample;
    delete browser.shiftSample;
  });
}
