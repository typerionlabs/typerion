import '#/index.css';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {renderOnServer} from '#/hydration.fixture.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';
import {TabBar} from '#/TabBar.tsx';
import type {Tab} from '#/TabBar.tsx';

/*
 * Constants.
 */

const EDITORS: readonly Tab<string>[] = [
  {value: 'typescript', label: 'TypeScript', panel: <p>Script editor</p>},
  {value: 'html', label: 'HTML', panel: <p>Markup editor</p>, problemCount: 2},
  {value: 'css', label: 'CSS', panel: <p>Style editor</p>}
];

/** Native layout rounds the indicator's offsets to CSS pixels. */
const TOLERANCE_PX = 1;
const SLIDE_MS = 150;

/*
 * Tests.
 */

test('a tab shows its own panel alone, and the arrow keys move to the next', async () => {
  const screen = await render(<TabBar label="Editors" tabs={EDITORS} defaultValue="html" />);

  await expect.element(screen.getByText('Markup editor')).toBeVisible();
  await expect.element(screen.getByText('Script editor')).not.toBeVisible();

  await userEvent.click(screen.getByText('CSS', {exact: true}));
  await expect.element(screen.getByText('Style editor')).toBeVisible();
  await expect.element(screen.getByText('Script editor')).not.toBeVisible();

  await userEvent.keyboard('{ArrowLeft}');
  await expect.element(screen.getByText('Markup editor')).toBeVisible();
});

test("each panel is named by its tab, and a tab's problems are said in words", async () => {
  const tabs = EDITORS.map(tab => (tab.value === 'css' ? {...tab, problemCount: 1} : tab));
  const screen = await render(<TabBar label="Editors" tabs={tabs} defaultValue="typescript" />);

  await userEvent.click(screen.getByText('CSS', {exact: true}));

  await expect.element(screen.getByRole('group', {name: 'CSS'})).toHaveTextContent('Style editor');
  await expect.element(screen.getByRole('radio', {name: 'HTML 2 problems'})).toBeInTheDocument();
  await expect.element(screen.getByRole('radio', {name: 'CSS 1 problem'})).toBeChecked();
});

test('a tab chosen before the page hydrates stays chosen, its panel showing', async () => {
  const server = renderOnServer(<TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" />);

  await userEvent.click(page.getByText('CSS', {exact: true}));
  await expect.element(page.getByText('Style editor')).toBeVisible();
  await server.hydrate();

  await expect.element(page.getByRole('radio', {name: 'CSS'})).toBeChecked();
  await expect.element(page.getByText('Style editor')).toBeVisible();
  const bar = page.getByRole('radiogroup', {name: 'Editors'}).element();
  expect(bar.querySelector('[data-tab-indicator]')!.getAnimations()).toEqual([]);
  expect(readIndicatorError(bar)).toBeLessThanOrEqual(TOLERANCE_PX);
});

test('a bar with more tabs than it can show says so', async () => {
  const many = Array.from({length: 7}, (_, index) => ({
    value: `${index}`,
    label: `Tab ${index}`,
    panel: undefined
  }));

  await expect(render(<TabBar label="Editors" tabs={many} defaultValue="0" />)).rejects.toThrow(
    'The tabs "Editors" have 7 tabs, past the 6 a bar shows.'
  );
});

for (const shape of ['rounded', 'sharp'] as const) {
  test(`${shape} hover stays separate from selection and keyboard focus without moving tabs`, async () => {
    const screen = await render(<TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" />);
    const bar = screen.getByRole('radiogroup').element();
    bar.parentElement!.setAttribute('data-tab-tint-shape', shape);
    const chosen = bar.querySelector('label')!;
    const html = screen.getByText('HTML', {exact: true});
    const face = html.element().closest('label')!;
    const muted = getComputedStyle(face).color;
    const before = face.getBoundingClientRect().toJSON();
    await userEvent.hover(html);
    expect(getComputedStyle(face).color).toBe(getComputedStyle(chosen).color);
    expect(getComputedStyle(face).color).not.toBe(muted);
    expect(face.getBoundingClientRect().toJSON()).toEqual(before);
    expect(getComputedStyle(face).borderBottomColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(face).cursor).toBe('default');
    expect(getComputedStyle(face).backgroundImage).not.toBe('none');
    await userEvent.click(html);
    expect(getComputedStyle(face).backgroundImage).toBe('none');
    expect(face.getBoundingClientRect().toJSON()).toEqual(before);
    await userEvent.click(screen.getByText('TypeScript', {exact: true}));
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(screen.getByRole('radio', {name: 'HTML 2 problems'})).toHaveFocus();
    expect(getComputedStyle(face).outlineStyle).toBe('solid');
    expect(Number.parseFloat(getComputedStyle(face).outlineWidth)).toBeGreaterThan(0);
  });

  test(`${shape} hover, selection and focus remain distinct in forced colors`, async () => {
    onTestFinished(() => emulateReaderMode('light'));
    await emulateReaderMode('forced colors');
    const screen = await render(<TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" />);
    screen.getByRole('radiogroup').element().parentElement!.setAttribute('data-tab-tint-shape', shape);
    const html = screen.getByText('HTML', {exact: true});
    const face = html.element().closest('label')!;
    await userEvent.hover(html);
    expect(getComputedStyle(face).outlineStyle).toBe('dotted');
    const indicator = screen.getByRole('radiogroup').element().querySelector('[data-tab-indicator]')!;
    expect(getComputedStyle(indicator).borderBottomWidth).toBe('2px');
    await userEvent.click(screen.getByText('TypeScript', {exact: true}));
    await userEvent.keyboard('{ArrowRight}');
    expect(getComputedStyle(face).outlineStyle).toBe('solid');
    expect(getComputedStyle(face).outlineWidth).toBe('2px');
    expect(getComputedStyle(face, '::before').content).toBe('none');
  });
}

test('contiguous slots preserve the former label positions and bar box', async () => {
  const screen = await render(<TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" />);
  await document.fonts.ready;
  const bar = screen.getByRole('radiogroup').element() as HTMLElement;
  const faces = [...bar.querySelectorAll('label')];
  const labels = faces.map(face => face.querySelector('span[id]')!);
  const before = labels.map(label => label.getBoundingClientRect().toJSON());
  const box = bar.getBoundingClientRect().toJSON();
  for (const [index, face] of faces.entries()) {
    if (index > 0) {
      expect(face.getBoundingClientRect().left).toBe(faces[index - 1]!.getBoundingClientRect().right);
    }
  }
  bar.style.columnGap = 'var(--ty-spacing-tab-gap)';
  for (const face of faces) {
    face.style.paddingInline = 'var(--ty-spacing-tab-inline)';
  }
  expect(labels.map(label => label.getBoundingClientRect().toJSON())).toEqual(before);
  expect(bar.getBoundingClientRect().toJSON()).toEqual(box);
});

test('the native animation clock slides once and ends under the selected tab in 150 ms', async () => {
  await cdp().send('Animation.enable');
  await cdp().send('Animation.setPlaybackRate', {playbackRate: 0});
  onTestFinished(async () => {
    await cdp().send('Animation.setPlaybackRate', {playbackRate: 1});
    await cdp().send('Animation.disable');
  });
  const screen = await render(<TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" />);
  const bar = screen.getByRole('radiogroup').element();
  const indicator = bar.querySelector<HTMLElement>('[data-tab-indicator]')!;
  expect(indicator.getAnimations()).toEqual([]);
  expect(readIndicatorError(bar)).toBeLessThanOrEqual(TOLERANCE_PX);
  const start = indicator.getBoundingClientRect().left;
  const box = bar.getBoundingClientRect().toJSON();
  await userEvent.click(screen.getByText('CSS', {exact: true}));
  const motions = indicator.getAnimations();
  expect(
    motions.some(motion => motion instanceof CSSTransition && motion.transitionProperty === 'transform')
  ).toBe(true);
  for (const motion of motions) {
    motion.pause();
    expect(motion.effect!.getTiming().duration).toBe(SLIDE_MS);
    motion.currentTime = SLIDE_MS / 2;
  }
  const target = bar.querySelector('input:checked')!.closest('label')!.getBoundingClientRect().left;
  expect(indicator.getBoundingClientRect().left).toBeGreaterThan(start);
  expect(indicator.getBoundingClientRect().left).toBeLessThan(target);
  expect(bar.getBoundingClientRect().toJSON()).toEqual(box);
  for (const motion of motions) {
    motion.currentTime = SLIDE_MS;
  }
  expect(readIndicatorError(bar)).toBeLessThanOrEqual(TOLERANCE_PX);
  expect(bar.getBoundingClientRect().toJSON()).toEqual(box);
});

test('reduced motion jumps and forced colors retain a structural selection mark', async () => {
  onTestFinished(() => emulateReaderMode('light'));
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [
      {name: 'prefers-reduced-motion', value: 'reduce'},
      {name: 'forced-colors', value: 'active'}
    ]
  });
  const screen = await render(<TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" />);
  const bar = screen.getByRole('radiogroup').element();
  await userEvent.click(screen.getByText('CSS', {exact: true}));
  const indicator = bar.querySelector<HTMLElement>('[data-tab-indicator]')!;
  expect(indicator.getAnimations()).toEqual([]);
  expect(readIndicatorError(bar)).toBeLessThanOrEqual(TOLERANCE_PX);
  expect(getComputedStyle(indicator).transitionProperty).toBe('none');
  expect(getComputedStyle(indicator).borderBottomStyle).toBe('solid');
  expect(Number.parseFloat(getComputedStyle(indicator).borderBottomWidth)).toBeGreaterThan(0);
  for (const face of bar.querySelectorAll('label')) {
    expect(getComputedStyle(face).borderBottomColor).toBe('rgba(0, 0, 0, 0)');
  }
});

for (const direction of ['ltr', 'rtl'] as const) {
  test(`wrapped ${direction} tabs keep the bar still while panels take their own height`, async () => {
    const tabs = EDITORS.map(tab => ({
      ...tab,
      panel: <div style={{height: tab.value === 'html' ? 120 : 40}}>{tab.panel}</div>
    }));
    const screen = await render(
      <div dir={direction} style={{width: 160}}>
        <TabBar label="Editors" tabs={tabs} defaultValue="typescript" />
        <p>Following cell</p>
      </div>
    );
    const bar = screen.getByRole('radiogroup').element();
    const root = bar.parentElement!;
    const following = screen.getByText('Following cell').element();
    const before = bar.getBoundingClientRect().toJSON();
    const shortHeight = root.getBoundingClientRect().height;
    const followingTop = following.getBoundingClientRect().top;
    for (const label of ['HTML', 'CSS', 'TypeScript']) {
      await userEvent.click(screen.getByText(label, {exact: true}));
      expect(bar.getBoundingClientRect().toJSON()).toEqual(before);
      const growth = label === 'HTML' ? 80 : 0;
      expect(root.getBoundingClientRect().height).toBe(shortHeight + growth);
      expect(following.getBoundingClientRect().top).toBe(followingTop + growth);
      await expect.poll(() => readIndicatorError(bar)).toBeLessThanOrEqual(TOLERANCE_PX);
      expect(bar.getBoundingClientRect().toJSON()).toEqual(before);
    }
    const selected = bar.querySelector('input:checked')!.closest('label')!;
    const oldWidth = selected.getBoundingClientRect().width;
    selected.style.paddingInline = '30px';
    await expect.poll(() => selected.getBoundingClientRect().width).toBeGreaterThan(oldWidth);
    await expect.poll(() => readIndicatorError(bar)).toBeLessThanOrEqual(TOLERANCE_PX);
  });
}

test('external controlled selection follows its owner, including a refused click', async () => {
  const screen = await render(
    <TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" value="typescript" />
  );
  const bar = screen.getByRole('radiogroup').element();
  await userEvent.click(screen.getByText('HTML', {exact: true}));
  await expect.element(screen.getByRole('radio', {name: 'TypeScript'})).toBeChecked();
  expect(readIndicatorError(bar)).toBeLessThanOrEqual(TOLERANCE_PX);
  await screen.rerender(<TabBar label="Editors" tabs={EDITORS} defaultValue="typescript" value="css" />);
  await expect.element(screen.getByRole('radio', {name: 'CSS'})).toBeChecked();
  await expect.poll(() => readIndicatorError(bar)).toBeLessThanOrEqual(TOLERANCE_PX);
});

/*
 * Helpers.
 */

function readIndicatorError(bar: Element): number {
  const indicator = bar.querySelector('[data-tab-indicator]')!.getBoundingClientRect();
  const selected = bar.querySelector('input:checked')!.closest('label')!.getBoundingClientRect();
  return Math.max(
    Math.abs(indicator.left - selected.left),
    Math.abs(indicator.right - selected.right),
    Math.abs(indicator.bottom - selected.bottom)
  );
}
