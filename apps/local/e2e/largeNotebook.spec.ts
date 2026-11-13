import {writeFile} from 'node:fs/promises';

import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';

import {openNotebookText} from './page.fixture.ts';

/*
 * Types.
 */

type Observation = {
  readonly event: 'input' | 'keydown' | 'mousemove';
  readonly key?: string;
  readonly source: string;
  readonly selector: string;
  readonly text: string;
  readonly activeParameter?: string;
  readonly diagnosticName?: string;
};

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
const CLEAN_TEXT = 'No type errors';
const ERROR_TEXT = '1 type error';
const HOVER_SELECTOR = '.cm-tooltip-hover .cm-typerion-docs';
const MEMBER_SELECTOR = '.cm-tooltip-autocomplete .cm-completionLabel';
const SIGNATURE_SELECTOR = '.cm-typerion-signature';

/** The PoC lets the prior pointer's warm window expire before its cold hover. */
const COLD_HOVER_SETTLE_MS = 500;
const WARMUP_PROPERTY = 'warmupOnly';
const SECOND_PROPERTY = 'secondOnly';

const CHECK_EDITS = [
  {source: makeProbeSource(1, 1), status: CLEAN_TEXT, diagnosticName: undefined},
  {source: makeDiagnosticSource(2, SECOND_PROPERTY), status: ERROR_TEXT, diagnosticName: SECOND_PROPERTY},
  {source: makeProbeSource(2, 2), status: CLEAN_TEXT, diagnosticName: undefined}
] as const;
const FINAL_SOURCE = CHECK_EDITS[2].source;
const NOTEBOOK = makeNotebook();

/*
 * Tests.
 */

test('500 mixed cells answer checks and language gestures within their budgets', async ({page}, testInfo) => {
  test.setTimeout(TEST_READY_MS);
  const timings: Record<string, number | readonly number[]> = {};
  try {
    const openedAt = Date.now();
    await openNotebookText(page, 'large-notebook.typerion.md', NOTEBOOK);
    await expect(page.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible({
      timeout: OPEN_MS
    });
    timings.openMs = Date.now() - openedAt;
    expect(timings.openMs).toBeLessThan(OPEN_MS);
    await expect(page.getByRole('article', {name: /^Cell cell-\d+$/})).toHaveCount(CELL_COUNT);

    const warmupSource = makeDiagnosticSource(1, WARMUP_PROPERTY);
    timings.checkWarmupMs = await measureEdit(page, warmupSource, ERROR_TEXT, WARMUP_PROPERTY);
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
    await page.waitForTimeout(COLD_HOVER_SETTLE_MS);
    timings.coldHoverMs = await measure(
      page,
      {event: 'mousemove', source: FINAL_SOURCE, selector: HOVER_SELECTOR, text: 'const value0: 2'},
      () => page.mouse.move(coldPoint.x, coldPoint.y)
    );
    await expect(page.locator(HOVER_SELECTOR)).toContainText('Shared number for the large notebook.');
    timings.warmHoverMs = await measure(
      page,
      {event: 'mousemove', source: FINAL_SOURCE, selector: HOVER_SELECTOR, text: 'const unit:'},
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
  status: string,
  diagnosticName: string | undefined
): Promise<number> {
  await page.locator(SOURCE_SELECTOR).click();
  await page.keyboard.press('ControlOrMeta+A');
  return measure(
    page,
    {event: 'input', source, selector: '[role="status"]', text: status, diagnosticName},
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
    {event: 'keydown', key, source: triggeredSource, selector, text, activeParameter},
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
        if (answer.textContent?.includes(request.text) !== true) {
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
