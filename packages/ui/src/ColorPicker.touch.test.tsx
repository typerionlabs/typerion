import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {ColorPicker} from '#/ColorPicker.tsx';
import type {ColorPickerProps} from '#/ColorPicker.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {expectOverlayFeedback} from '#/overlayFeedback.fixture.ts';

/*
 * Constants.
 */

const LINE: ColorPickerProps = {
  label: 'Line',
  value: '#1f77b4',
  onChange: () => undefined,
  defaultValue: '#1f77b4'
};

/*
 * Tests.
 */

test('a disabled color needs no callback, rests unavailable, and wakes unavailable', async () => {
  const {onChange: _onChange, ...line} = LINE;
  const server = renderOnServer(<ColorPicker {...line} value="#ff8800" isDisabled />);
  const resting = server.container.querySelector('[role="group"]')!;

  expect(Number(getComputedStyle(resting).opacity)).toBeLessThan(1);
  expect(resting.querySelector('button')?.disabled).toBe(true);
  await server.hydrate();

  const hex = page.getByRole('textbox', {name: 'Line'});
  await expect.element(hex).toBeDisabled();
  expect(Number(getComputedStyle(page.getByRole('group', {name: 'Line'}).element()).opacity)).toBeLessThan(1);
  await expect.element(page.getByRole('button', {name: 'Color picker Line'})).toBeDisabled();
  await expect.element(page.getByRole('button', {name: 'Reset Line'})).toBeDisabled();
});

test('a color swatch keeps its feedback after a finger opens the picker', async () => {
  const screen = await render(<ColorPicker {...LINE} />);
  await expect.element(screen.getByRole('textbox', {name: 'Line'})).toBeInTheDocument();

  await expectOverlayFeedback({
    trigger: screen.getByRole('button', {name: 'Color picker Line'}),
    overlay: screen.getByRole('dialog', {name: 'Line'}),
    property: 'backgroundImage',
    pointer: 'touch',
    treatment: 'hover'
  });
});
