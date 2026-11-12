import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {ColorPicker} from '#/ColorPicker.tsx';
import type {ColorPickerProps} from '#/ColorPicker.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {expectOverlayFeedback} from '#/overlayFeedback.fixture.ts';
import {emulateTouchScreen} from '#/pointer.fixture.ts';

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

test('a disabled color needs no callback, rests unavailable, and wakes unavailable', async () => {
  await emulateTouchScreen();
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

test('a hex typed, then disabled and enabled before it is taken, is dropped even on leaving', async () => {
  const onChange = vi.fn();
  const screen = await render(<ColorPicker {...LINE} onChange={onChange} />);
  const hex = screen.getByRole('textbox', {name: 'Line'});

  await userEvent.fill(hex, '#FF8800');
  await screen.rerender(<ColorPicker {...LINE} onChange={onChange} isDisabled />);
  await screen.rerender(<ColorPicker {...LINE} onChange={onChange} />);
  await userEvent.click(hex);
  await userEvent.click(document.body);

  expect(onChange).not.toHaveBeenCalled();
  await expect.element(hex).toHaveValue('#1F77B4');
});

test('disabling an open picker closes it, enabling leaves it shut, and Reset waits too', async () => {
  const onChange = vi.fn();
  const changed = {...LINE, value: '#ff8800', onChange};
  const screen = await render(<ColorPicker {...changed} />);
  await userEvent.click(screen.getByRole('button', {name: 'Color picker Line'}));
  await expect.element(page.getByRole('dialog', {name: 'Line'})).toBeVisible();

  await screen.rerender(<ColorPicker {...changed} isDisabled />);
  await expect.element(page.getByRole('dialog', {name: 'Line'})).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Reset Line'})).toBeDisabled();
  await screen.rerender(<ColorPicker {...changed} />);

  await expect.element(screen.getByRole('button', {name: 'Reset Line'})).toBeEnabled();
  await expect.element(page.getByRole('dialog', {name: 'Line'})).not.toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});

for (const pointer of ['mouse', 'touch'] as const) {
  test(`a color swatch keeps its feedback after a ${pointer} opens the picker`, async () => {
    const screen = await render(<ColorPicker {...LINE} />);
    await expect.element(screen.getByRole('textbox', {name: 'Line'})).toBeInTheDocument();

    await expectOverlayFeedback({
      trigger: screen.getByRole('button', {name: 'Color picker Line'}),
      overlay: screen.getByRole('dialog', {name: 'Line'}),
      property: 'backgroundImage',
      pointer,
      treatment: 'hover'
    });
  });
}

/*
 * Helpers.
 */

/** The color with its own value, as a page keeps it. */
function KeptColor(props: ColorPickerProps) {
  const [color, setColor] = useState(props.value);
  return <ColorPicker {...props} value={color} onChange={setColor} />;
}
