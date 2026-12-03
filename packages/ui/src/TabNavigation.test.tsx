import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

import {renderOnServer} from '#/hydration.fixture.tsx';
import {emulateReaderMode, READER_MODES} from '#/media.fixture.ts';
import {TabBar} from '#/TabBar.tsx';
import {TabNavigation} from '#/TabNavigation.tsx';

const LINKS = [
  {href: '/files', label: 'Write a file'},
  {href: '/account', label: 'Connect your account'}
];
const CPU_SLOWDOWN = 6;
const REST_FRAMES = 12;
const FRAME_TOLERANCE_PX = 0.05;
const properties = [
  'color',
  'backgroundImage',
  'borderBottomColor',
  'borderBottomWidth',
  'borderRadius',
  'fontFamily',
  'fontSize',
  'lineHeight',
  'padding',
  'outlineColor',
  'outlineStyle',
  'outlineWidth',
  'outlineOffset',
  'minHeight'
] as const;

test('page destinations and the current page are available before hydration', async () => {
  const server = renderOnServer(
    <TabNavigation label="Notebook workflow" links={LINKS} currentHref="/account" />
  );
  const navigation = server.container.querySelector('nav')!;
  const links = [...navigation.querySelectorAll('a')];
  expect(links.map(link => [link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
    ['/files', null],
    ['/account', 'page']
  ]);
  await server.hydrate();
  expect(navigation.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
});

test.each(['light', 'dark'] as const)(
  'the selected underline is flat before and after hydration in %s',
  async mode => {
    await emulateReaderMode(mode);
    onTestFinished(() => emulateReaderMode('light'));
    const server = renderOnServer(
      <>
        <TabNavigation label="Pages" links={LINKS} currentHref="/files" />
        <TabBar
          label="Panels"
          tabs={LINKS.map(link => ({value: link.href, label: link.label, panel: <p>{link.href}</p>}))}
          defaultValue="/files"
        />
      </>
    );
    const faces = server.container.querySelectorAll(
      ':is(a[aria-current], label:has(input:checked)) > [data-tab-indicator]'
    );
    for (const face of faces) {
      const style = getComputedStyle(face);
      expect(style.borderBottomLeftRadius).toBe('0px');
      expect(style.borderBottomRightRadius).toBe('0px');
      expect(style.borderBottomStyle).toBe('solid');
      expect(style.borderBottomColor).not.toBe('rgba(0, 0, 0, 0)');
    }
    await server.hydrate();
    for (const indicator of faces) {
      const style = getComputedStyle(indicator);
      expect(style.borderRadius).toBe('0px');
      expect(style.visibility).toBe('visible');
      expect(style.borderBottomStyle).toBe('solid');
    }
  }
);

test.each(READER_MODES)('page and panel tabs share their visual states in %s', async mode => {
  await emulateReaderMode(mode);
  onTestFinished(() => emulateReaderMode('light'));
  const screen = await render(
    <>
      <TabNavigation label="Pages" links={LINKS} currentHref="/files" />
      <TabBar
        label="Panels"
        tabs={LINKS.map(link => ({value: link.href, label: link.label, panel: <p>{link.href}</p>}))}
        defaultValue="/files"
      />
    </>
  );
  await userEvent.unhover(screen.container);
  const navigation = screen.getByRole('navigation', {name: 'Pages'}).element();
  const panels = screen.getByRole('radiogroup', {name: 'Panels'}).element();
  const links = [...navigation.querySelectorAll('a')];
  const faces = [...panels.querySelectorAll('label')];
  const pageIndicator = navigation.querySelector<HTMLElement>('[aria-current] > [data-tab-indicator]')!;
  const panelIndicator = panels.querySelector<HTMLElement>(
    'label:has(input:checked) > [data-tab-indicator]'
  )!;
  const readFace = (element: Element) => {
    const style = getComputedStyle(element);
    const {width, height} = element.getBoundingClientRect();
    return {width, height, styles: properties.map(property => style[property])};
  };
  for (const index of [0, 1]) {
    expect(readFace(links[index]!)).toEqual(readFace(faces[index]!));
  }
  expect(readFace(pageIndicator)).toEqual(readFace(panelIndicator));
  expect(getComputedStyle(pageIndicator).borderRadius).toBe('0px');
  expect(getComputedStyle(pageIndicator).borderBottomStyle).toBe('solid');
  for (const index of [0, 1]) {
    await userEvent.hover(links[index]!);
    const pageHover = readFace(links[index]!);
    await userEvent.hover(faces[index]!);
    expect(readFace(faces[index]!)).toEqual(pageHover);
  }
  await userEvent.unhover(faces[1]!);
  await userEvent.keyboard('{Tab}{Tab}');
  await expect.element(links[1]!).toHaveFocus();
  const focusProperties = ['outlineColor', 'outlineStyle', 'outlineWidth', 'outlineOffset'] as const;
  const pageFocus = focusProperties.map(property => getComputedStyle(links[1]!)[property]);
  await userEvent.keyboard('{Tab}{ArrowRight}');
  await expect.element(faces[1]!.querySelector('input')!).toHaveFocus();
  expect(focusProperties.map(property => getComputedStyle(faces[1]!)[property])).toEqual(pageFocus);
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('a route change slides the existing underline and reduced motion jumps', async () => {
  const screen = await render(<TabNavigation label="Pages" links={LINKS} currentHref="/files" />);
  const navigation = screen.getByRole('navigation').element();
  const before = navigation.getBoundingClientRect().toJSON();
  await screen.rerender(<TabNavigation label="Pages" links={LINKS} currentHref="/account" />);
  const indicator = navigation.querySelector<HTMLElement>('[aria-current] > [data-tab-indicator]')!;
  const animations = indicator.getAnimations();
  expect(
    animations.some(
      animation =>
        animation.effect instanceof KeyframeEffect &&
        animation.effect.getKeyframes().some(frame => frame.transform !== 'none')
    )
  ).toBe(true);
  await Promise.all(animations.map(animation => animation.finished));
  expect(indicator.getBoundingClientRect().left).toBeCloseTo(
    navigation.querySelector('[aria-current="page"]')!.getBoundingClientRect().left,
    0
  );
  expect(navigation.getBoundingClientRect().toJSON()).toEqual(before);
  await cdp().send('Emulation.setEmulatedMedia', {
    features: [{name: 'prefers-reduced-motion', value: 'reduce'}]
  });
  onTestFinished(() => emulateReaderMode('light'));
  await screen.rerender(<TabNavigation label="Pages" links={LINKS} currentHref="/files" />);
  const settled = navigation.querySelector<HTMLElement>('[aria-current] > [data-tab-indicator]')!;
  expect(settled.getAnimations()).toEqual([]);
  expect(getComputedStyle(settled).transitionProperty).toBe('none');
  expect(settled.getBoundingClientRect().left).toBeCloseTo(
    navigation.querySelector('[aria-current="page"]')!.getBoundingClientRect().left,
    0
  );
});

test('selection slides only once across rerenders and never reverses its painted edges', async () => {
  await cdp().send('Emulation.setCPUThrottlingRate', {rate: CPU_SLOWDOWN});
  onTestFinished(async () => {
    await cdp().send('Emulation.setCPUThrottlingRate', {rate: 1});
  });
  const links = [
    {href: '/', label: 'Try it'},
    {href: '/examples', label: 'Examples'},
    {href: '/constants', label: 'Constants'}
  ];
  const screen = await render(<TabNavigation label="Pages" links={links} currentHref="/examples" />);
  await document.fonts.ready;
  const navigation = screen.getByRole('navigation').element();
  for (const href of ['/constants', '/', '/examples']) {
    const motions = new Set<Animation>();
    const read = () => {
      const indicator = [...navigation.querySelectorAll('[data-tab-indicator]')].find(
        element => getComputedStyle(element).visibility === 'visible'
      )!;
      const {left, width} = indicator.getBoundingClientRect();
      for (const animation of indicator.getAnimations()) {
        if (
          animation.effect instanceof KeyframeEffect &&
          animation.effect.getKeyframes().some(frame => frame.transform !== undefined)
        ) {
          motions.add(animation);
        }
      }
      return {left, width};
    };
    const first = read();
    const frames = sampleSelection(navigation, href, read);
    await screen.rerender(<TabNavigation label="Pages" links={links} currentHref={href} />);
    await screen.rerender(<TabNavigation label="Pages" links={[...links]} currentHref={href} />);
    const samples = [first, ...(await frames)];
    const last = samples.at(-1)!;
    expect(motions.size).toBe(1);
    for (const dimension of ['left', 'width'] as const) {
      const direction = Math.sign(last[dimension] - first[dimension]);
      for (const [index, frame] of samples.entries()) {
        const previous = samples[Math.max(0, index - 1)]![dimension];
        expect((frame[dimension] - previous) * direction).toBeGreaterThanOrEqual(-FRAME_TOLERANCE_PX);
      }
    }
    const target = navigation.querySelector('[aria-current="page"]')!.getBoundingClientRect();
    expect(last.left).toBeCloseTo(target.left, 1);
    expect(last.width).toBeCloseTo(target.width, 1);
  }
});

/**
 * @sideEffect Samples each paint until the route has no motion for a full transition's worth of frames.
 */
async function sampleSelection<Value>(
  navigation: Element,
  href: string,
  read: () => Value,
  resting = 0
): Promise<Value[]> {
  await new Promise(requestAnimationFrame);
  const value = read();
  const isResting =
    navigation.querySelector('[aria-current="page"]')!.getAttribute('href') === href &&
    navigation.getAnimations({subtree: true}).length === 0;
  const rest = isResting ? resting + 1 : 0;
  return rest === REST_FRAMES ? [value] : [value, ...(await sampleSelection(navigation, href, read, rest))];
}
