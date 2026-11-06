import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {ColorPicker} from '#/ColorPicker.tsx';
import type {ColorPickerProps} from '#/ColorPicker.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {computePointAlong, pressMouse, releaseMouse} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

/** Holds the picker's chunk back until a test lets it load. The chunk loads once per file. */
const pickerLoad = vi.hoisted(() => ({hasStarted: false, gate: Promise.resolve()}));

vi.mock('#/ColorPickerField.tsx', async importOriginal => {
  pickerLoad.hasStarted = true;
  await pickerLoad.gate;
  return importOriginal();
});

const LINE: ColorPickerProps = {
  label: 'Line',
  value: '#1f77b4',
  onChange: () => undefined,
  defaultValue: '#1f77b4'
};

/*
 * Tests.
 */

// First in the file, while the picker's chunk is yet to load.
test('a click on the swatch while the picker loads opens it, though the picker takes its place mid-click', async () => {
  const load = {release: () => undefined as void};
  pickerLoad.gate = new Promise(resolve => {
    load.release = resolve;
  });
  const screen = await render(<KeptColor {...LINE} />);
  await expect.poll(() => pickerLoad.hasStarted).toBe(true);
  const onSwatch = computePointAlong(screen.getByRole('button', {name: 'Color picker Line'}).element(), 0.5);

  await pressMouse(onSwatch);
  load.release();
  await expect.element(screen.getByRole('textbox', {name: 'Line'})).toBeInTheDocument();
  await releaseMouse(onSwatch);

  await expect.element(page.getByRole('dialog', {name: 'Line'})).toBeVisible();
});

test('the woken field takes a typed hex, and sends it in lower case', async () => {
  const onChange = vi.fn();
  const screen = await render(<ColorPicker {...LINE} onChange={onChange} />);
  const hex = screen.getByRole('textbox', {name: 'Line'});

  await userEvent.fill(hex, '#FF8800');
  await userEvent.keyboard('{Enter}');

  expect(onChange).toHaveBeenLastCalledWith('#ff8800');
});

test('Reset after a typed hex shows the color it goes back to', async () => {
  const screen = await render(<KeptColor {...LINE} />);
  const hex = screen.getByRole('textbox', {name: 'Line'});

  await userEvent.fill(hex, '#FF8800');
  await userEvent.keyboard('{Enter}');
  await userEvent.click(screen.getByRole('button', {name: 'Reset Line'}));

  await expect.element(hex).toHaveValue('#1F77B4');
});

test('a press on the swatch before the page hydrates opens the picker once it has loaded', async () => {
  const server = renderOnServer(<KeptColor {...LINE} />);

  await userEvent.click(page.getByRole('button', {name: 'Color picker Line'}));
  await server.hydrate();

  await expect.element(page.getByRole('dialog', {name: 'Line'})).toBeVisible();
  await expect.element(page.getByRole('slider', {name: 'Hue'})).toBeInTheDocument();
});

test('a color that is no six-digit hex says so', async () => {
  await expect(render(<ColorPicker {...LINE} value="blue" />)).rejects.toThrow(
    'The color "Line" needs six-digit hex, such as #1f77b4, not "blue".'
  );
});

/*
 * Helpers.
 */

/** The color with its own value, as a page keeps it. */
function KeptColor(props: ColorPickerProps) {
  const [color, setColor] = useState(props.value);
  return <ColorPicker {...props} value={color} onChange={setColor} />;
}
