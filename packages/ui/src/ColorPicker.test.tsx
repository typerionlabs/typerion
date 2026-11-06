import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {ColorPicker} from '#/ColorPicker.tsx';
import type {ColorPickerProps} from '#/ColorPicker.tsx';
import {renderOnServer} from '#/hydration.fixture.tsx';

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

/*
 * Helpers.
 */

/** The color with its own value, as a page keeps it. */
function KeptColor(props: ColorPickerProps) {
  const [color, setColor] = useState(props.value);
  return <ColorPicker {...props} value={color} onChange={setColor} />;
}
