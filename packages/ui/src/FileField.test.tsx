import '#/index.css';
import {useId, useState} from 'react';
import {afterEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import type {ChosenFile} from '#/fileChoice.ts';
import {FileField} from '#/FileField.tsx';

/*
 * Tests.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

test('a file picked through the field’s input is its value, named with its size', async () => {
  const onChange = vi.fn();
  const screen = await render(<LaunchesField onChange={onChange} />);

  await userEvent.upload(screen.getByLabelText('launches'), new File(['a,b\n1,2'], 'launches.csv'));

  await expect.element(screen.getByText('launches.csv')).toBeVisible();
  await expect.element(screen.getByText('7 bytes')).toBeVisible();
  expect(onChange).toHaveBeenCalledOnce();
});

test('a dropped file of a type it takes is its value, and one it doesn’t take is refused in words', async () => {
  const onChange = vi.fn();
  const screen = await render(<LaunchesField onChange={onChange} />);
  const zone = screen.getByText('Drop a file here').element();

  await dropFiles(zone, [new File(['hi'], 'notes.txt', {type: 'text/plain'})]);
  await expect.element(screen.getByText('That isn’t a CSV or TSV file')).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  await dropFiles(zone, [new File(['a,b'], 'launches.csv', {type: 'text/csv'})]);

  await expect.element(screen.getByText('launches.csv')).toBeVisible();
  expect(onChange).toHaveBeenCalledOnce();
});

test('text dragged over the field is not taken for a file, and dropping it does nothing', async () => {
  const onChange = vi.fn();
  const screen = await render(<LaunchesField onChange={onChange} />);
  const zone = screen.getByText('Drop a file here').element();
  const text = new DataTransfer();
  text.setData('text/plain', 'launches');
  // A drag a script makes allows no effect, where one a reader brings from another app allows copying.
  vi.spyOn(DataTransfer.prototype, 'effectAllowed', 'get').mockReturnValue('copyMove');

  zone.dispatchEvent(new DragEvent('dragenter', {bubbles: true, cancelable: true, dataTransfer: text}));
  // A frame for the field to draw what the drag means, so the check reads what it drew.
  await new Promise(requestAnimationFrame);
  expect(zone.textContent).toBe('Drop a file here');
  zone.dispatchEvent(new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer: text}));

  await expect.element(screen.getByText('CSV or TSV')).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
});

test('a file pasted while the field’s button has focus is its value', async () => {
  const onChange = vi.fn();
  const screen = await render(<LaunchesField onChange={onChange} />);
  await userEvent.keyboard('{Tab}');
  const input = screen.getByLabelText('launches').element();
  await expect.element(screen.getByLabelText('launches')).toHaveFocus();
  const clipboard = new DataTransfer();
  clipboard.items.add(new File(['a,b'], 'launches.csv', {type: 'text/csv'}));

  input.dispatchEvent(
    new ClipboardEvent('paste', {bubbles: true, cancelable: true, clipboardData: clipboard})
  );

  await expect.element(screen.getByText('launches.csv')).toBeVisible();
  expect(onChange).toHaveBeenCalledOnce();
});

test('Remove empties the field', async () => {
  const screen = await render(<LaunchesField onChange={() => undefined} />);

  await userEvent.upload(screen.getByLabelText('launches'), new File(['a,b'], 'launches.csv'));
  await userEvent.click(screen.getByRole('button', {name: 'Remove'}));

  await expect.element(screen.getByText('Drop a file here')).toBeVisible();
});

test('a disabled chosen field keeps its file through a drop, then accepts a replacement when enabled', async () => {
  const onChange = vi.fn();
  const screen = await render(<LaunchesField onChange={onChange} />);
  await userEvent.upload(screen.getByLabelText('launches'), new File(['a,b'], 'launches.csv'));
  await screen.rerender(<LaunchesField onChange={onChange} isDisabled />);
  await expect.element(screen.getByLabelText('launches')).toBeDisabled();
  await expect.element(screen.getByRole('button', {name: 'Remove'})).toBeDisabled();
  const zone = screen.getByText('launches.csv').element();
  await dropFiles(zone, [new File(['c,d'], 'missions.csv')]);
  await expect.element(screen.getByText('launches.csv')).toBeVisible();
  expect(onChange).toHaveBeenCalledOnce();

  await screen.rerender(<LaunchesField onChange={onChange} />);
  await dropFiles(zone, [new File(['c,d'], 'missions.csv')]);
  await expect.element(screen.getByText('missions.csv')).toBeVisible();
});

/*
 * Helpers.
 */

function LaunchesField({
  onChange,
  isDisabled
}: {
  onChange: (files: readonly File[]) => void;
  isDisabled?: boolean;
}) {
  const labelId = useId();
  const [value, setValue] = useState<readonly ChosenFile[]>([]);
  return (
    <>
      <span id={labelId}>launches</span>
      <FileField
        labelId={labelId}
        accept={['.csv', '.tsv']}
        count="one"
        value={value}
        isDisabled={isDisabled}
        onChange={files => {
          setValue(files);
          onChange(files);
        }}
      />
    </>
  );
}

/**
 * Drags `files` from outside the page onto `target` and lets go, as a file manager's drag does. A file
 * a script adds to a drag has no file-system entry in Chromium, as one from the device has, so the drag
 * gives it one.
 * @sideEffect Dispatches drag events at `target`, and stands in for drag items' entries until the test ends.
 */
async function dropFiles(target: Element, files: readonly File[]): Promise<void> {
  const entry = {isFile: true, isDirectory: false} as FileSystemEntry;
  const entrySpy = vi.spyOn(DataTransferItem.prototype, 'webkitGetAsEntry').mockReturnValue(entry);
  onTestFinished(() => entrySpy.mockRestore());
  const dataTransfer = new DataTransfer();
  for (const file of files) {
    dataTransfer.items.add(file);
  }
  const box = target.getBoundingClientRect();
  const at = {clientX: box.left + box.width / 2, clientY: box.top + box.height / 2};
  for (const type of ['dragenter', 'dragover', 'drop']) {
    target.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer, ...at}));
    // Each step lands on a frame of its own, as a real drag's do.
    await new Promise(requestAnimationFrame);
  }
}
