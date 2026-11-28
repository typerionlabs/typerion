import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const READY_MS = 60_000;
const SLOW_RUN_MS = 1500;
const MOVES = 12;
const THUMB_EDGE_PX = 2;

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
  const observation = await status.evaluateHandle(element => {
    const seen = new Set<string | null>();
    const record = () => seen.add(element.getAttribute('title'));
    const observer = new MutationObserver(record);
    observer.observe(element, {attributes: true, childList: true, subtree: true, characterData: true});
    record();
    return {seen, observer};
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

/*
 * Helpers.
 */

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
