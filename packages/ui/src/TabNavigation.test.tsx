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
  const navigation = screen.getByRole('navigation', {name: 'Pages'}).element();
  const panels = screen.getByRole('radiogroup', {name: 'Panels'}).element();
  const links = [...navigation.querySelectorAll('a')];
  const faces = [...panels.querySelectorAll('label')];
  const pageIndicator = navigation.querySelector<HTMLElement>('[data-tab-indicator]')!;
  const panelIndicator = panels.querySelector<HTMLElement>('[data-tab-indicator]')!;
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
  const indicator = navigation.querySelector<HTMLElement>('[data-tab-indicator]')!;
  const before = navigation.getBoundingClientRect().toJSON();
  await screen.rerender(<TabNavigation label="Pages" links={LINKS} currentHref="/account" />);
  const animations = indicator.getAnimations();
  expect(
    animations.some(
      animation => animation instanceof CSSTransition && animation.transitionProperty === 'transform'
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
  expect(indicator.getAnimations()).toEqual([]);
  expect(getComputedStyle(indicator).transitionProperty).toBe('none');
  expect(indicator.getBoundingClientRect().left).toBeCloseTo(
    navigation.querySelector('[aria-current="page"]')!.getBoundingClientRect().left,
    0
  );
});
