import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {FileButton} from '#/FileButton.tsx';
import {expectSteadyButton} from '#/fileField.fixture.tsx';

/*
 * Tests.
 */

test.each(['wide', 'narrow'] as const)(
  'a %s field drawn as its button alone, by mouse, is as tall once a file is chosen, and offers no Remove',
  async width => {
    await expectSteadyButton(width);
  }
);

test('its button alone looks the same as a button beside it, at rest, hovered and focused, light and dark', async () => {
  onTestFinished(() => document.documentElement.classList.remove('dark'));
  const screen = await render(<ButtonRow />);
  const plain = screen.getByRole('button', {name: 'New notebook'}).element();
  const file = screen.getByText('Open…', {exact: true}).element();

  for (const scheme of ['light', 'dark'] as const) {
    document.documentElement.classList.toggle('dark', scheme === 'dark');
    expect(readLook(file)).toEqual(readLook(plain));
  }
  await userEvent.hover(plain);
  const hovered = readLook(plain);
  await userEvent.hover(file);
  expect(readLook(file)).toEqual(hovered);
  await userEvent.unhover(file);
  await userEvent.keyboard('{Tab}');
  const focused = readLook(plain);
  await userEvent.keyboard('{Tab}');
  expect(readLook(file)).toEqual(focused);
});

test('its button alone is one stop for the keyboard, named as its label, and a control that chooses a file', async () => {
  const screen = await render(<ButtonRow />);
  const input = screen.getByRole('button', {name: 'Open…', exact: true});

  await userEvent.keyboard('{Tab}');
  await userEvent.keyboard('{Tab}');
  await expect.element(input).toHaveFocus();
  expect(input.element()).toHaveProperty('type', 'file');
  await userEvent.keyboard('{Tab}');
  await expect.element(input).not.toHaveFocus();
});

test('its button alone says why a file it doesn’t take is refused, on a line of its own', async () => {
  const onChange = vi.fn();
  const screen = await render(<ButtonRow onChange={onChange} />);
  const input = screen.getByRole('button', {name: 'Open…', exact: true});

  await userEvent.upload(input, new File(['hi'], 'notes.txt', {type: 'text/plain'}));

  const refusal = screen.getByRole('alert');
  await expect.element(refusal).toBeVisible();
  await expect.element(input).toHaveAccessibleDescription(refusal.element().textContent ?? '');
  expect(onChange).not.toHaveBeenCalled();
});

test('its button alone is hit by the pointer at its label, never its input, which would show a native tooltip, and a click on it still opens the picker', async () => {
  const screen = await render(<ButtonRow />);
  const input = screen.getByRole('button', {name: 'Open…', exact: true}).element() as HTMLInputElement;
  const label = input.closest('label');
  const box = (label as HTMLElement).getBoundingClientRect();
  const opened = vi.fn((event: Event) => event.preventDefault());
  input.addEventListener('click', opened);

  expect(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)).toBe(label);
  await userEvent.click(screen.getByText('Open…', {exact: true}));
  expect(opened).toHaveBeenCalledOnce();
});

test.each(['disabled', 'unavailable'] as const)(
  'a pick opened before the button becomes %s needs a fresh dialog',
  async availability => {
    const onChange = vi.fn();
    const props = {label: 'Open…', accept: ['.csv'], count: 'one' as const, onChange};
    const screen = await render(<FileButton {...props} />);
    const input = screen.getByRole('button', {name: 'Open…', exact: true});
    input.element().addEventListener('click', event => event.preventDefault());
    const launches = new File(['a,b'], 'launches.csv');

    (input.element() as HTMLInputElement).click();
    await screen.rerender(
      <FileButton
        {...props}
        isDisabled={availability === 'disabled'}
        aria-disabled={availability === 'unavailable'}
      />
    );
    await expect.element(input).toHaveAttribute(availability === 'disabled' ? 'disabled' : 'aria-disabled');
    await screen.rerender(<FileButton {...props} />);
    await userEvent.upload(input, launches);
    expect(onChange).not.toHaveBeenCalled();

    (input.element() as HTMLInputElement).click();
    await userEvent.upload(input, launches);
    expect(onChange).toHaveBeenCalledExactlyOnceWith([launches]);
  }
);

/*
 * Helpers.
 */

function ButtonRow({onChange = () => undefined}: {onChange?: (files: readonly File[]) => void}) {
  return (
    <div>
      <Button>New notebook</Button>
      <FileButton label="Open…" accept={['.typerion.md']} count="one" onChange={onChange} />
    </div>
  );
}

/** What a reader sees of a button: its box, its colors, and its focus ring. */
function readLook(element: Element) {
  const style = getComputedStyle(element);
  return {
    height: element.getBoundingClientRect().height,
    padding: style.padding,
    border: style.border,
    borderRadius: style.borderRadius,
    color: style.color,
    background: `${style.backgroundColor} ${style.backgroundImage}`,
    font: style.font,
    outline: style.outline,
    outlineOffset: style.outlineOffset
  };
}
