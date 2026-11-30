import '#/index.css';
import axe from 'axe-core';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {renderOnServer} from '#/hydration.fixture.tsx';
import {emulateReaderMode, READER_MODES} from '#/media.fixture.ts';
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

test.each(READER_MODES)('links retain selection, hover, focus and accessibility in %s', async mode => {
  await emulateReaderMode(mode);
  onTestFinished(() => emulateReaderMode('light'));
  const screen = await render(<TabNavigation label="Notebook workflow" links={LINKS} currentHref="/files" />);
  const navigation = screen.getByRole('navigation', {name: 'Notebook workflow'});
  const current = navigation.getByRole('link', {name: 'Write a file'});
  const other = navigation.getByRole('link', {name: 'Connect your account'});
  const box = navigation.element().getBoundingClientRect().toJSON();
  const selectedStyle = getComputedStyle(current.element());
  const selectedBorder = selectedStyle.borderBottomColor;
  expect(selectedBorder).not.toBe('rgba(0, 0, 0, 0)');
  expect((await axe.run(navigation.element())).violations).toEqual([]);
  await userEvent.hover(other);
  if (mode === 'forced colors') {
    expect(getComputedStyle(other.element()).outlineStyle).toBe('dotted');
  } else {
    expect(getComputedStyle(other.element()).backgroundImage).not.toBe('none');
  }
  expect(getComputedStyle(other.element()).borderBottomColor).toBe('rgba(0, 0, 0, 0)');
  expect(getComputedStyle(current.element()).borderBottomColor).toBe(selectedBorder);
  await userEvent.keyboard('{Tab}{Tab}');
  await expect.element(other).toHaveFocus();
  expect(getComputedStyle(other.element()).outlineStyle).toBe('solid');
  expect(navigation.element().getBoundingClientRect().toJSON()).toEqual(box);
  expect((await axe.run(navigation.element())).violations).toEqual([]);
  await screen.rerender(<TabNavigation label="Notebook workflow" links={LINKS} currentHref="/account" />);
  await expect.element(other).toHaveAttribute('aria-current', 'page');
  await expect.element(current).not.toHaveAttribute('aria-current');
  expect(getComputedStyle(other.element()).borderBottomColor).toBe(selectedBorder);
  expect(navigation.element().getBoundingClientRect().toJSON()).toEqual(box);
});
