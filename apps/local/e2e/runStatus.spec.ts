import type {Locator, Page} from '@playwright/test';

import {LANGUAGE_LOAD_MS, openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Types.
 */

/** Every distinct text a cell drew while watched, so a flash shows as a second entry. */
type SeenTexts = {
  readonly captions: readonly string[];
  readonly statuses: readonly string[];
  readonly hasExportsGroup: boolean;
  readonly hasBlankConsole: boolean;
  readonly isSliderReplaced: boolean;
};

/*
 * Constants.
 */

const READY_MS = 60_000;
const SLOW_RUN_MS = 1500;
const MOVES = 12;
const THUMB_EDGE_PX = 2;

/** A Python cell that reads its own slider and prints, exporting nothing. */
const CHOOSER = `---
typerion: 1
title: Chooser
summary: ''
---

\`\`\`py {#chooser}
import typerion.input as ui
amount = ui.slider(min=0, max=10, value=5, step=1)
print(f"You chose {amount}.")
\`\`\`
`;

/** An edit left unrun: a notice for the unawaited call, and a line that would print if it ran. */
const UNRUN_EDIT = '\nfrom asyncio import sleep\nsleep(1000)\nprint("The edit ran.")';

/*
 * Tests.
 */

test('quick control reruns retain their header text and width while their results change', async ({page}) => {
  await openNotebookText(page, 'quick-status.typerion.md', computeNotebook(0));
  const answer = page.getByRole('article', {name: 'Cell answer', exact: true});
  const status = answer.locator('header [role="status"]');
  const exports = answer.getByRole('group', {name: 'Exports', exact: true});
  await expect(exports).toContainText('result0', {timeout: READY_MS});
  await expect(status).toHaveAttribute('title', /^Ran in/);
  const settled = await status.getAttribute('title');
  const width = await status.evaluate(element => element.getBoundingClientRect().width);
  const observation = await answer.evaluateHandle(article => {
    const element = article.querySelector('header [role="status"]')!;
    const seen = new Set<string | null>();
    const captions = new Set<string>();
    const record = () => {
      seen.add(element.getAttribute('title'));
      captions.add(article.querySelector('[data-output-label]')?.textContent ?? '');
    };
    const observer = new MutationObserver(record);
    observer.observe(article, {attributes: true, childList: true, subtree: true, characterData: true});
    record();
    return {seen, captions, observer};
  });
  try {
    const slider = page.getByRole('slider', {name: 'Level', exact: true});
    const box = await slider.boundingBox();
    if (box === null) {
      throw new Error('The loaded slider has no box.');
    }
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + THUMB_EDGE_PX, y);
    await page.mouse.down();
    try {
      await page.mouse.move(box.x + box.width - THUMB_EDGE_PX, y, {steps: MOVES});
    } finally {
      await page.mouse.up();
    }
    await expect(exports).toContainText('result100');
    expect(await status.getAttribute('title')).toBe(settled);
    expect(await status.evaluate(element => element.getBoundingClientRect().width)).toBe(width);
    expect(await observation.evaluate(watch => [...watch.seen])).toEqual([settled]);
    expect(await observation.evaluate(watch => [...watch.captions])).toEqual(['Output']);
  } finally {
    await observation.evaluate(watch => watch.observer.disconnect());
    await observation.dispose();
  }
});

test('a slow control rerun shows busy from the press and clears it with each new result', async ({page}) => {
  await openNotebookText(page, 'slow-status.typerion.md', computeNotebook(SLOW_RUN_MS));
  const answer = page.getByRole('article', {name: 'Cell answer', exact: true});
  const status = answer.locator('header [role="status"]');
  const exports = answer.getByRole('group', {name: 'Exports', exact: true});
  await expect(exports).toContainText('result0', {timeout: READY_MS});
  const observation = await answer.evaluateHandle(element => {
    const mismatches = new Set<string>();
    const previous = {output: element.querySelector('[role="group"]')?.textContent ?? ''};
    const record = () => {
      const output = element.querySelector('[role="group"]')?.textContent ?? '';
      const status = element.querySelector('header [role="status"]')?.getAttribute('title') ?? '';
      if (previous.output !== output && status.includes('Running')) {
        mismatches.add(output);
      }
      previous.output = output;
    };
    const observer = new MutationObserver(record);
    observer.observe(element, {childList: true, subtree: true, characterData: true});
    record();
    return {mismatches, observer};
  });
  try {
    await page.getByRole('slider', {name: 'Level', exact: true}).focus();
    await page.keyboard.press('ArrowRight');
    await expect(status).toHaveAttribute('title', 'Running…');
    await page.keyboard.press('ArrowRight');
    await expect(exports).toContainText('result2');
    await expect(status).toHaveAttribute('title', /^Ran in/);
    expect(await observation.evaluate(watch => [...watch.mismatches])).toEqual([]);
  } finally {
    await observation.evaluate(watch => watch.observer.disconnect());
    await observation.dispose();
  }
});

test('reruns from a cell slider draw nothing new but their result, and an unrun edit stays named', async ({
  page
}) => {
  test.setTimeout(LANGUAGE_LOAD_MS * 2);
  await openNotebookText(page, 'chooser.typerion.md', CHOOSER);
  const chooser = page.getByRole('article', {name: 'Cell chooser', exact: true});
  const consoleOutput = chooser.getByRole('list', {name: 'Console output', exact: true});
  await expect(consoleOutput).toHaveText('You chose 5.', {timeout: LANGUAGE_LOAD_MS});
  // The first run loaded Python, so its first rerun is expected to be slow and says so at once.
  await dragSlider(page, chooser, 6);
  await expect(consoleOutput).toHaveText('You chose 6.');
  await expect(chooser.locator('header [role="status"]')).toHaveAttribute('title', /^Ran in/);

  const quick = await watchCell(chooser);
  await dragSlider(page, chooser, 10);
  await expect(consoleOutput).toHaveText('You chose 10.');
  expect(await readSeen(quick)).toEqual({
    captions: ['Output'],
    statuses: [''],
    hasExportsGroup: false,
    hasBlankConsole: false,
    isSliderReplaced: false
  });

  await chooser.getByRole('textbox', {name: 'Source of cell chooser', exact: true}).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(UNRUN_EDIT);
  await expect(chooser.locator('[data-output-label]')).toHaveText('Output · Code changed', {
    timeout: LANGUAGE_LOAD_MS
  });
  await expect(chooser.locator('header [role="status"]')).toHaveAttribute('title', '1 notice', {
    timeout: LANGUAGE_LOAD_MS
  });
  const edited = await watchCell(chooser);
  await dragSlider(page, chooser, 0);
  await expect(consoleOutput).toHaveText('You chose 0.');
  expect(await readSeen(edited)).toEqual({
    captions: ['Output · Code changed'],
    statuses: ['1 notice'],
    hasExportsGroup: false,
    hasBlankConsole: false,
    isSliderReplaced: false
  });
});

/*
 * Helpers.
 */

/** @sideEffect Drags the cell's slider to `value` in single steps, as a hand would. */
async function dragSlider(page: Page, cell: Locator, value: number): Promise<void> {
  const slider = cell.getByRole('slider');
  const box = await slider.boundingBox();
  if (box === null) {
    throw new Error('The slider has no box.');
  }
  const y = box.y + box.height / 2;
  const from = Number(await slider.getAttribute('aria-valuenow'));
  const xAt = (step: number) => box.x + THUMB_EDGE_PX + ((box.width - 2 * THUMB_EDGE_PX) * step) / 10;
  await page.mouse.move(xAt(from), y);
  await page.mouse.down();
  try {
    await page.mouse.move(xAt(value), y, {steps: MOVES});
  } finally {
    await page.mouse.up();
  }
}

/** @sideEffect Records, on every change in the cell, what its caption, status, exports and console show. */
async function watchCell(cell: Locator) {
  return cell.evaluateHandle(article => {
    const captions = new Set<string>();
    const statuses = new Set<string>();
    const slider = article.querySelector('input[type="range"]');
    const seen = {hasExportsGroup: false, hasBlankConsole: false, isSliderReplaced: false};
    const textOf = (selector: string) => article.querySelector(selector)?.textContent ?? '';
    const record = () => {
      captions.add(textOf('[data-output-label]'));
      statuses.add(textOf('header [role="status"] > span'));
      seen.hasExportsGroup ||= article.querySelector('[role="group"][aria-label="Exports"]') !== null;
      seen.hasBlankConsole ||= textOf('[aria-label="Console output"]') === '';
      seen.isSliderReplaced ||= article.querySelector('input[type="range"]') !== slider;
    };
    const observer = new MutationObserver(record);
    observer.observe(article, {attributes: true, childList: true, subtree: true, characterData: true});
    record();
    return {captions, statuses, seen, observer};
  });
}

async function readSeen(watch: Awaited<ReturnType<typeof watchCell>>): Promise<SeenTexts> {
  const seen = await watch.evaluate(({captions, statuses, seen: flags, observer}) => {
    observer.disconnect();
    return {captions: [...captions], statuses: [...statuses], ...flags};
  });
  await watch.dispose();
  return seen;
}

function computeNotebook(delayMs: number): string {
  return `---
typerion: 1
title: Run status
summary: ''
---

\`\`\`ts {#level}
import {slider} from 'typerion:input';
export const level = slider({label: 'Level', min: 0, max: 100, value: 0, step: 1});
\`\`\`

\`\`\`ts {#answer}
import {level} from 'cell:level';
const input = level.get();
${delayMs === 0 ? '' : `await new Promise<void>(resolve => setTimeout(resolve, ${delayMs}));`}
export const result = input;
\`\`\`
`;
}
