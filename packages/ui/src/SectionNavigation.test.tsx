import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {afterEach, expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {emulateReaderMode, READER_MODES} from '#/media.fixture.ts';
import {readControlFeedback} from '#/overlayFeedback.fixture.ts';
import {hoverMouse, moveMouse} from '#/pointer.fixture.ts';
import {SectionNavigation} from '#/SectionNavigation.tsx';
import type {NavigationSection} from '#/SectionNavigation.tsx';

/*
 * Constants.
 */

const SECTIONS: readonly NavigationSection[] = [
  {id: 'general', label: 'General', children: <p>Appearance choices</p>},
  {id: 'files', label: 'Files', children: <p>File storage choices</p>},
  {id: 'shortcuts', label: 'Shortcuts', children: <p>Keyboard choices</p>}
];
const DESKTOP = {width: 1280, height: 900};
const PHONE = {width: 390, height: 844};

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
});

test.each(READER_MODES)('selection and independent hover stay visible in %s', async mode => {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  await emulateReaderMode(mode);
  const screen = await render(<Sections />);
  const active = screen.getByRole('tab', {name: 'General', exact: true}).element();
  const other = screen.getByRole('tab', {name: 'Files', exact: true}).element();
  await moveMouse({x: DESKTOP.width - 1, y: DESKTOP.height - 1});
  expect(getComputedStyle(active).cursor).toBe('default');
  expect(getComputedStyle(other).cursor).toBe('default');
  const selected = readControlFeedback(active, 'fill-and-outline');
  const rest = readControlFeedback(other, 'fill-and-outline');
  expect(selected).not.toBe(rest);
  await hoverMouse(other);
  await expect.poll(() => readControlFeedback(other, 'fill-and-outline')).not.toBe(rest);
  expect(readControlFeedback(active, 'fill-and-outline')).toBe(selected);
  expect((await axe.run(screen.container)).violations).toEqual([]);
  await hoverMouse(active);
  await expect.poll(() => readControlFeedback(active, 'fill-and-outline')).not.toBe(selected);
  expect(readControlFeedback(other, 'fill-and-outline')).toBe(rest);
  expect((await axe.run(screen.container)).violations).toEqual([]);
  await moveMouse({x: DESKTOP.width - 1, y: DESKTOP.height - 1});
  expect(readControlFeedback(active, 'fill-and-outline')).toBe(selected);
});
test('vertical arrows select one section without moving its content window', async () => {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  const screen = await render(<Sections />);
  const before = screen.getByRole('tabpanel', {name: 'General'}).element().getBoundingClientRect();
  await userEvent.click(screen.getByRole('tab', {name: 'Files', exact: true}));
  await expect
    .element(screen.getByRole('tabpanel', {name: 'Files'}).getByText('File storage choices'))
    .toBeVisible();
  await expect.element(screen.getByText('Appearance choices')).not.toBeInTheDocument();
  await userEvent.keyboard('{ArrowDown}');
  const panel = screen.getByRole('tabpanel', {name: 'Shortcuts'});
  await expect.element(panel.getByText('Keyboard choices')).toBeVisible();
  const after = panel.element().getBoundingClientRect();
  expect({x: after.x, y: after.y, width: after.width, height: after.height}).toEqual({
    x: before.x,
    y: before.y,
    width: before.width,
    height: before.height
  });
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test('a phone opens the first section too, and Back restores its tab without changing the frame', async () => {
  await page.viewport(PHONE.width, PHONE.height);
  onTestFinished(() => page.viewport(DESKTOP.width, DESKTOP.height));
  const screen = await render(<Sections />);
  await expect.element(screen.getByRole('tablist', {name: 'Sections'})).toBeVisible();
  await expect.element(screen.getByText('Appearance choices')).not.toBeVisible();
  const root = screen.container.firstElementChild!.getBoundingClientRect();
  await userEvent.click(screen.getByRole('tab', {name: 'General', exact: true}));
  const panel = screen.getByRole('tabpanel', {name: 'General'});
  await expect.element(panel).toBeVisible();
  await expect.element(panel).toHaveFocus();
  expect(getComputedStyle(screen.container.querySelector('[role="tablist"]')!).display).toBe('none');
  expect(screen.container.firstElementChild!.getBoundingClientRect().height).toBe(root.height);
  expect((await axe.run(screen.container)).violations).toEqual([]);
  await userEvent.click(screen.getByRole('button', {name: 'All sections'}));
  await expect.element(screen.getByRole('tab', {name: 'General', exact: true})).toHaveFocus();
  await userEvent.click(screen.getByRole('tab', {name: 'Files', exact: true}));
  await expect.element(screen.getByRole('tabpanel', {name: 'Files'})).toBeVisible();
});

test('an addressed section opens its detail immediately on a phone', async () => {
  await page.viewport(PHONE.width, PHONE.height);
  onTestFinished(() => page.viewport(DESKTOP.width, DESKTOP.height));
  const screen = await render(<Sections initial="files" />);
  await expect.element(screen.getByRole('tabpanel', {name: 'Files'})).toBeVisible();
  expect(getComputedStyle(screen.container.querySelector('[role="tablist"]')!).display).toBe('none');
});

test('an addressed section takes focus without scrolling a sheet that is still sliding in', async () => {
  await page.viewport(PHONE.width, PHONE.height);
  onTestFinished(() => page.viewport(DESKTOP.width, DESKTOP.height));
  // As a sheet's track holds it out of sight, one window over, before it slides in.
  const screen = await render(
    <div data-testid="track" style={{display: 'flex', width: PHONE.width, overflowX: 'hidden'}}>
      <div style={{flex: 'none', width: PHONE.width}} />
      <div style={{flex: 'none', width: PHONE.width}}>
        <Sections initial="files" />
      </div>
    </div>
  );
  const panel = screen.getByRole('tabpanel', {name: 'Files'});
  await expect.element(panel).toHaveFocus();
  expect(screen.getByTestId('track').element().scrollLeft).toBe(0);
});

/*
 * Helpers.
 */

function Sections({initial}: {initial?: string}) {
  const [selected, setSelected] = useState(initial);
  return (
    <SectionNavigation label="Sections" sections={SECTIONS} selected={selected} onChange={setSelected} />
  );
}
