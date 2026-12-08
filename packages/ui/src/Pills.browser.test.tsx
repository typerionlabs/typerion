import '#/index.css';
import {composeStories} from '@storybook/react-vite';
import axe from 'axe-core';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import * as singleStories from '#/ChoicePills.stories.tsx';
import {ChoicePills} from '#/ChoicePills.tsx';
import * as multipleStories from '#/MultiChoicePills.stories.tsx';
import {MultiChoicePills} from '#/MultiChoicePills.tsx';

const STORIES = [
  {role: 'radio', Story: composeStories(singleStories).LongLabels},
  {role: 'checkbox', Story: composeStories(multipleStories).LongLabels}
] as const;
const VIEWPORT_WIDTHS = [320, 640];
const UNBROKEN_LABEL = 'Mercury'.repeat(30);

for (const {role, Story} of STORIES) {
  test(`${role} long-label story wraps inside a narrow column and keeps keyboard selection`, async () => {
    const {innerWidth, innerHeight} = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const screen = await render(<Story />);
    const group = screen.getByRole('group').element();
    for (const width of VIEWPORT_WIDTHS) {
      await page.viewport(width, innerHeight);
      expectContainedPills(group);
      const face = group.querySelectorAll('label > span')[1]!;
      const range = document.createRange();
      range.selectNodeContents(face);
      expect(range.getClientRects().length).toBeGreaterThan(1);
    }
    await userEvent.keyboard('{Tab}');
    const focused = document.activeElement!;
    expect(focused.matches('input')).toBe(true);
    expect(getComputedStyle(focused.closest('label')!).outlineStyle).toBe('solid');
    if (role === 'radio') {
      await userEvent.keyboard('{ArrowRight}');
      await expect.element(screen.getByRole(role).nth(2)).toBeChecked();
    } else {
      await userEvent.keyboard(' ');
      await expect.element(screen.getByRole(role).nth(0)).not.toBeChecked();
    }
    expect((await axe.run(screen.container)).violations).toEqual([]);
  });
}

for (const selection of ['single', 'multiple'] as const) {
  test(`${selection} choice breaks an unspaced label without growing a flex column`, async () => {
    const options = [{value: 'long', label: UNBROKEN_LABEL}];
    const screen = await render(
      <div style={{display: 'flex', width: 224}}>
        {selection === 'single' ? (
          <ChoicePills label="Planet" options={options} value="long" isDisabled />
        ) : (
          <MultiChoicePills label="Planet" options={options} value={['long']} isDisabled />
        )}
      </div>
    );
    const group = screen.getByRole('group').element();
    expectContainedPills(group);
    expect(screen.container.firstElementChild!.scrollWidth).toBe(224);
  });
}

function expectContainedPills(group: Element) {
  const bounds = group.getBoundingClientRect();
  const row = group.querySelector('div')!;
  expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  for (const pill of group.querySelectorAll('label')) {
    const box = pill.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(bounds.left);
    expect(box.right).toBeLessThanOrEqual(bounds.right);
    expect(pill.scrollWidth).toBeLessThanOrEqual(pill.clientWidth);
    const face = pill.querySelector('span')!;
    expect(face.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom);
  }
}
