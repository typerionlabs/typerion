import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {Steps} from '#/Steps.tsx';
import type {Step} from '#/Steps.tsx';

/*
 * Constants.
 */

const LABELS = ['Sending', 'Checking', 'Building', 'Publishing'];
const FAILURE = 'The compiler is unavailable. Try publishing again.';

/*
 * Tests.
 */

test('step transitions keep every row steady, identify current work and describe a failure', async () => {
  await page.viewport(320, 640);
  const steps: Step[] = LABELS.map(label => ({label, state: 'not-started'}));
  const screen = await render(<Steps label="Publishing progress" steps={steps} />);
  const list = screen.getByRole('list', {name: 'Publishing progress'});
  const before = [...list.element().children].map(readBox);
  for (const state of ['in-progress', 'done', 'failed'] as const) {
    await screen.rerender(
      <Steps label="Publishing progress" steps={steps.map(step => ({...step, state, message: FAILURE}))} />
    );
    expect([...list.element().children].map(readBox)).toEqual(before);
  }
  await screen.rerender(
    <Steps
      label="Publishing progress"
      steps={[
        {label: 'Sending', state: 'done'},
        {label: 'Checking', state: 'in-progress'},
        {label: 'Building', state: 'failed', message: FAILURE},
        {label: 'Publishing', state: 'not-started'}
      ]}
    />
  );
  await expect.element(screen.getByRole('progressbar', {name: 'Checking'})).toBeVisible();
  const rows = list.element().children;
  expect(rows[1]?.getAttribute('aria-current')).toBe('step');
  expect(rows[2]?.getAttribute('aria-current')).toBeNull();
  await expect.element(screen.getByRole('listitem').nth(2)).toHaveAccessibleDescription(FAILURE);
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

/*
 * Helpers.
 */

function readBox(element: Element) {
  const {x, y, width, height} = element.getBoundingClientRect();
  return {x, y, width, height};
}
