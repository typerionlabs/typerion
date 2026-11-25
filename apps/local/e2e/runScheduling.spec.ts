import type {Locator, Page} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText, waitForRuntimeIdle} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

type CellSource = {readonly language: 'ts' | 'py' | 'r'; readonly name: string; readonly source: string};
type Move = {
  readonly sliderIndex: number;
  readonly key: 'ArrowRight' | 'ArrowLeft';
};

/*
 * Constants.
 */

/** Keeps an unrelated TypeScript run visibly ahead of Python. */
const SLOW_SECONDS = 6;
const RERUN_MS = 60_000;
const DIAMOND_RUNS = 4;
const STRESS_MOVES = 24;
const STRESS_SEED = 7;
const RANDOM_MULTIPLIER = 1_103_515_245;
const RANDOM_INCREMENT = 12_345;
const RANDOM_MODULUS = 2_147_483_648;
const RIGHT_PROBABILITY = 0.75;

const LEVEL_CELL: CellSource = {
  language: 'ts',
  name: 'level',
  source: `import {slider} from 'typerion:input';

export const level = slider({label: 'Level', min: 0, max: 30, value: 0, step: 1});`
};

const SLOW_CELL: CellSource = {
  language: 'py',
  name: 'slow',
  source: `import time

time.sleep(${SLOW_SECONDS})
slept = ${SLOW_SECONDS}

__all__ = ['slept']`
};

const DOUBLED_CELL: CellSource = {
  language: 'ts',
  name: 'doubled',
  source: `import {level} from 'cell:level';

export const doubled = level.get() * 2;`
};

/*
 * Tests.
 */

test('a TypeScript non-reader passes a slow Python cell on Run all and on a slider move', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  const errors = collectErrors(page);
  await openCells(page, [LEVEL_CELL, SLOW_CELL, DOUBLED_CELL]);
  const slow = cellOf(page, 'slow');
  const doubled = cellOf(page, 'doubled');

  // Run all admits the unrelated cells together without relying on opening behavior.
  await page.getByRole('button', {name: 'Run all', exact: true}).click({timeout: LANGUAGE_LOAD_MS});
  await expect(exportsOf(doubled)).toContainText(shown('doubled', 0), {timeout: LANGUAGE_LOAD_MS});
  await expect(statusOf(slow)).toHaveAttribute('title', /^(Running…|Still running)$/);
  await expect(exportsOf(slow)).toContainText(shown('slept', SLOW_SECONDS), {timeout: LANGUAGE_LOAD_MS});

  await runCell(page, 'slow');
  await expect(statusOf(slow)).toHaveAttribute('title', /^(Running…|Still running)$/);
  await cellOf(page, 'level').getByRole('slider', {name: 'Level'}).focus();
  await page.keyboard.press('ArrowRight');
  await expect(exportsOf(doubled)).toContainText(shown('doubled', 2), {timeout: RERUN_MS});
  await expect(statusOf(slow)).toHaveAttribute('title', /^(Running…|Still running)$/);
  await expect(statusOf(slow)).toHaveAttribute('title', /^Ran in/, {timeout: RERUN_MS});
  expect([...errors]).toEqual([]);
});

test('a newer run replaces a slow older run in its cell and reader', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  const errors = collectErrors(page);
  await openCells(page, [
    {language: 'py', name: 'source', source: versionSource(1, 0)},
    {
      language: 'ts',
      name: 'reader',
      source: `import {version} from 'cell:source';

export const read = version;`
    }
  ]);
  const source = cellOf(page, 'source');
  const reader = cellOf(page, 'reader');
  await runCell(page, 'source');
  await expect(exportsOf(reader)).toContainText(shown('read', 1), {timeout: LANGUAGE_LOAD_MS});

  await rewrite(page, 'source', versionSource(2, SLOW_SECONDS));
  await runCell(page, 'source');
  await expect(statusOf(source)).toHaveAttribute('title', /^(Running…|Still running)$/);
  await rewrite(page, 'source', versionSource(3, 0));
  await runCell(page, 'source');

  await expect(exportsOf(reader)).toContainText(shown('read', 3), {timeout: RERUN_MS});
  await expect(exportsOf(source)).toContainText(shown('version', 3));
  await waitForRuntimeIdle(page);
  await expect(exportsOf(reader)).toContainText(shown('read', 3));
  await expect(exportsOf(source)).toContainText(shown('version', 3));
  expect([...errors]).toEqual([]);
});

test('a diamond across languages reads both sides from one run during rapid reruns', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  const errors = collectErrors(page);
  await openCells(page, [
    {language: 'ts', name: 'top', source: stampSource(0)},
    {
      language: 'py',
      name: 'left',
      source: `import time

from cell.top import stamp

time.sleep(0.5)
left_seen = stamp

__all__ = ['left_seen']`
    },
    {
      language: 'r',
      name: 'right',
      source: `#' @export
right_seen <- cell.top::stamp`
    },
    {
      language: 'ts',
      name: 'bottom',
      source: `import {left_seen} from 'cell:left';
import {right_seen} from 'cell:right';

export const pair = \`\${left_seen}|\${right_seen}\`;`
    }
  ]);
  const bottom = cellOf(page, 'bottom');
  await runCell(page, 'top');
  await expect(exportsOf(bottom)).toContainText('0|0', {timeout: LANGUAGE_LOAD_MS});

  // Observe every rendered change, including a mixed pair shorter than a polling interval.
  const watch = await exportsOf(bottom).evaluateHandle(element => {
    const seen = new Set<string>();
    const record = () => {
      const pair = /(\d+)\|(\d+)/.exec(element.textContent ?? '');
      if (pair !== null) {
        seen.add(pair[0]);
      }
    };
    const observer = new MutationObserver(record);
    observer.observe(element, {childList: true, characterData: true, subtree: true});
    record();
    return {seen, observer};
  });
  try {
    for (const stamp of Array.from({length: DIAMOND_RUNS}, (_, index) => index + 1)) {
      await rewrite(page, 'top', stampSource(stamp));
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(exportsOf(cellOf(page, 'top'))).toContainText(shown('stamp', stamp));
    }
    const last = `${DIAMOND_RUNS}|${DIAMOND_RUNS}`;
    await expect(exportsOf(bottom)).toContainText(last, {timeout: RERUN_MS});
    await waitForRuntimeIdle(page);
    await expect(exportsOf(bottom)).toContainText(last);
    const seen = await watch.evaluate(observation => [...observation.seen]);
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.filter(pair => pair.split('|')[0] !== pair.split('|')[1])).toEqual([]);
  } finally {
    await watch.evaluate(observation => observation.observer.disconnect());
    await watch.dispose();
  }
  expect([...errors]).toEqual([]);
});

test('rapid slider moves across three languages end like a sequential run', async ({page}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 3);
  const errors = collectErrors(page);
  await openCells(page, [
    {
      language: 'ts',
      name: 'a',
      source: `import {slider} from 'typerion:input';

export const a = slider({label: 'A', min: 0, max: 9, value: 0, step: 1});`
    },
    {
      language: 'py',
      name: 'b',
      source: `import typerion.input as ui

b = ui.slider(min=0, max=9, value=0, step=1, label='B')

__all__ = ['b']`
    },
    {
      language: 'r',
      name: 'c',
      source: `#' @export
c <- typerion::slider(min = 0, max = 9, value = 0, step = 1, label = "C")`
    },
    {
      language: 'py',
      name: 'hundreds',
      source: `from cell.a import a

hundreds = a * 100

__all__ = ['hundreds']`
    },
    {
      language: 'r',
      name: 'tens',
      source: `#' @export
tens <- cell.b::b * 10`
    },
    {
      language: 'ts',
      name: 'total',
      source: `import {c} from 'cell:c';
import {hundreds} from 'cell:hundreds';
import {tens} from 'cell:tens';

export const total = Number(hundreds) + Number(tens) + Number(c);`
    }
  ]);
  const total = cellOf(page, 'total');
  // Targeting the final reader also runs all five of its stale inputs.
  await runCell(page, 'total');
  await expect(exportsOf(total)).toContainText(shown('total', 0), {timeout: LANGUAGE_LOAD_MS});

  const sliders = [
    cellOf(page, 'a').getByRole('slider', {name: 'A'}),
    cellOf(page, 'b').getByRole('slider', {name: 'B'}),
    cellOf(page, 'c').getByRole('slider', {name: 'C'})
  ] as const;
  for (const move of createMoves(STRESS_SEED, sliders.length)) {
    const slider = sliders[move.sliderIndex];
    if (slider === undefined) {
      throw new Error(`Missing slider ${move.sliderIndex}.`);
    }
    await slider.focus();
    const bounds = await slider.evaluate(element => {
      const input = element as HTMLInputElement;
      return {value: Number(input.value), min: Number(input.min), max: Number(input.max)};
    });
    await page.keyboard.press(move.key);
    const direction = move.key === 'ArrowRight' ? 1 : -1;
    await expect(slider).toHaveValue(
      String(Math.max(bounds.min, Math.min(bounds.max, bounds.value + direction)))
    );
  }
  const [a, b, c] = await Promise.all(sliders.map(async slider => Number(await slider.inputValue())));
  const expected = a! * 100 + b! * 10 + c!;
  expect(expected).toBeGreaterThan(0);
  await expect(exportsOf(total)).toContainText(shown('total', expected), {timeout: RERUN_MS * 2});
  await waitForRuntimeIdle(page);
  await expect(exportsOf(total)).toContainText(shown('total', expected));
  expect([...errors]).toEqual([]);
});

/*
 * Helpers.
 */

/** @sideEffect Opens a file-backed draft and waits for its real three-language checker. */
async function openCells(page: Page, cells: readonly CellSource[]): Promise<void> {
  const text = [
    '---',
    'typerion: 1',
    'title: Run scheduling',
    '---',
    '',
    ...cells.flatMap(cell => [`\`\`\`${cell.language} {#${cell.name}}`, cell.source, '```', ''])
  ].join('\n');
  await openNotebookText(page, 'scheduling.typerion.md', text);
  await expect(
    page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)})
  ).toBeVisible({
    timeout: LANGUAGE_LOAD_MS
  });
}

function stampSource(stamp: number): string {
  return `export const stamp = ${stamp};`;
}

function versionSource(version: number, sleepSeconds: number): string {
  return `import time

time.sleep(${sleepSeconds})
version = ${version}

__all__ = ['version']`;
}

function cellOf(page: Page, cellName: string): Locator {
  return page.getByRole('article', {name: `Cell ${cellName}`, exact: true});
}

function exportsOf(cell: Locator): Locator {
  return cell.getByRole('group', {name: 'Exports', exact: true});
}

function statusOf(cell: Locator): Locator {
  return cell.locator('header > [role="status"][title]');
}

function shown(name: string, value: number): RegExp {
  return new RegExp(`${name}\\s*=?\\s*${value}$`);
}

/** @sideEffect Starts a targeted run with its stale inputs and readers. */
async function runCell(page: Page, cellName: string): Promise<void> {
  await page
    .getByRole('button', {name: `Run cell ${cellName}`, exact: true})
    .click({timeout: LANGUAGE_LOAD_MS});
}

/** @sideEffect Replaces the source through the cell's CodeMirror editor. */
async function rewrite(page: Page, cellName: string, source: string): Promise<void> {
  await page.locator(`.cm-content[aria-label="Source of cell ${cellName}"]`).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
}

/** @sideEffect Collects uncaught browser errors for this case. */
function collectErrors(page: Page): ReadonlySet<string> {
  const errors = new Set<string>();
  page.on('pageerror', error => errors.add(error.message));
  return errors;
}

/** Keeps a failing sequence reproducible, with the PoC's seed and three draws per move. */
function createMoves(seed: number, sliderCount: number): readonly Move[] {
  return Array.from({length: STRESS_MOVES}).reduce<{readonly seed: number; readonly moves: readonly Move[]}>(
    previous => {
      const slider = nextRandom(previous.seed);
      const direction = nextRandom(slider);
      const delay = nextRandom(direction);
      return {
        seed: delay,
        moves: [
          ...previous.moves,
          {
            sliderIndex: Math.floor((slider / RANDOM_MODULUS) * sliderCount),
            key: direction / RANDOM_MODULUS < RIGHT_PROBABILITY ? 'ArrowRight' : 'ArrowLeft'
          }
        ]
      };
    },
    {seed, moves: []}
  ).moves;
}

function nextRandom(seed: number): number {
  return (seed * RANDOM_MULTIPLIER + RANDOM_INCREMENT) % RANDOM_MODULUS;
}
