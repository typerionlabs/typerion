import '#/index.css';
import {useEffect, useId, useState} from 'react';
import {flushSync} from 'react-dom';
import {afterEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import type {ChosenFile} from '#/fileChoice.ts';
import {FileField} from '#/FileField.tsx';
import {emulateTouchScreen} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

/** How far a field's height may move between its states before a reader would see it. */
const STEADY_HEIGHT_PX = 0.5;

/** Narrower than the design system's narrow breakpoint, where the actions take a line of their own. */
const NARROW_WIDTH_PX = 320;

const WIDE_WIDTH_PX = 1024;

const PAGE_HEIGHT_PX = 720;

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

test.each(
  ['wide', 'narrow'].flatMap(width =>
    ['mouse', 'touch'].flatMap(pointer =>
      [
        {accept: ['.csv', '.tsv'], count: 'one', file: 'launches.csv'},
        {accept: ['image/*'], count: 'several', file: 'photo.png'}
      ].map(field => ({width, pointer, ...field}))
    )
  ) as readonly {
    readonly width: 'wide' | 'narrow';
    readonly pointer: 'mouse' | 'touch';
    readonly accept: readonly string[];
    readonly count: 'one' | 'several';
    readonly file: string;
  }[]
)(
  'a $width field for $count of $accept, by $pointer, is as tall chosen and after Remove as it was empty',
  async ({width, pointer, accept, count, file}) => {
    await emulatePage(width, pointer);
    const screen = await render(<ChoosingField accept={accept} count={count} />);
    const zone = screen.container.querySelector('[data-state]');
    if (zone === null) {
      throw new Error('The field drew no zone.');
    }
    const empty = zone.getBoundingClientRect().height;

    await userEvent.upload(screen.getByLabelText('upload'), new File(['a'], file));
    await expect.element(screen.getByText(file)).toBeVisible();
    const chosen = zone.getBoundingClientRect().height;
    await userEvent.click(screen.getByRole('button', {name: 'Remove'}));
    await expect.poll(() => zone.getAttribute('data-state')).toBe('empty');
    const removed = zone.getBoundingClientRect().height;

    expect(Math.abs(chosen - empty)).toBeLessThanOrEqual(STEADY_HEIGHT_PX);
    expect(Math.abs(removed - empty)).toBeLessThanOrEqual(STEADY_HEIGHT_PX);
  }
);

test.each(
  ['wide', 'narrow'].flatMap(width => ['mouse', 'touch'].map(pointer => ({width, pointer}))) as readonly {
    readonly width: 'wide' | 'narrow';
    readonly pointer: 'mouse' | 'touch';
  }[]
)(
  'a $width field drawn as its button alone, by $pointer, is as tall once a file is chosen, and offers no Remove',
  async ({width, pointer}) => {
    await emulatePage(width, pointer);
    const screen = await render(<ChoosingButton />);
    const button = screen.getByText('Open…').element();
    const empty = button.getBoundingClientRect().height;

    await userEvent.upload(screen.getByLabelText('Open…'), new File(['a'], 'launches.csv'));
    await expect.element(screen.getByText('1 chosen')).toBeInTheDocument();

    expect(Math.abs(button.getBoundingClientRect().height - empty)).toBeLessThanOrEqual(STEADY_HEIGHT_PX);
    expect(screen.container.querySelector('button')).toBeNull();
  }
);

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

test('a drop whose files arrive after the field is disabled and enabled again is dropped', async () => {
  const onChange = vi.fn();
  const toggle: {setIsDisabled: (isDisabled: boolean) => void} = {setIsDisabled: () => undefined};
  const screen = await render(
    <SwitchedField
      onChange={onChange}
      onReady={setIsDisabled => {
        toggle.setIsDisabled = setIsDisabled;
      }}
    />
  );
  const zone = screen.getByText('Drop a file here').element();
  const missions = new File(['c,d'], 'missions.csv', {type: 'text/csv'});

  await dropFiles(zone, [missions], () => {
    flushSync(() => toggle.setIsDisabled(true));
    flushSync(() => toggle.setIsDisabled(false));
  });
  await new Promise(requestAnimationFrame);
  expect(onChange).not.toHaveBeenCalled();

  await dropFiles(zone, [missions]);
  await expect.element(screen.getByText('missions.csv')).toBeVisible();
});

test('a disabled field needs no callback, and Remove is unavailable', async () => {
  const labelId = 'launches-label';
  const screen = await render(
    <>
      <span id={labelId}>launches</span>
      <FileField
        labelId={labelId}
        accept={['.csv']}
        count="one"
        value={[{name: 'launches.csv', size: 3, type: 'text/csv'}]}
        isDisabled
      />
    </>
  );

  await expect.element(screen.getByLabelText('launches')).toBeDisabled();
  await expect.element(screen.getByRole('button', {name: 'Remove'})).toBeDisabled();
});

test('a pick from a dialog opened before the field was disabled and enabled again is not taken', async () => {
  const onChange = vi.fn();
  const screen = await render(<LaunchesField onChange={onChange} />);
  const input = screen.getByLabelText('launches');
  input.element().addEventListener('click', event => event.preventDefault());
  const launches = new File(['a,b'], 'launches.csv');

  (input.element() as HTMLInputElement).click();
  await screen.rerender(<LaunchesField onChange={onChange} isDisabled />);
  await screen.rerender(<LaunchesField onChange={onChange} />);
  await userEvent.upload(input, launches);
  expect(onChange).not.toHaveBeenCalled();

  (input.element() as HTMLInputElement).click();
  await userEvent.upload(input, launches);
  expect(onChange).toHaveBeenCalledOnce();
});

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

/*
 * Helpers.
 */

/** @sideEffect Sets the page's width and pointer until the test ends. */
async function emulatePage(width: 'wide' | 'narrow', pointer: 'mouse' | 'touch'): Promise<void> {
  const {innerWidth, innerHeight} = window;
  await page.viewport(width === 'wide' ? WIDE_WIDTH_PX : NARROW_WIDTH_PX, PAGE_HEIGHT_PX);
  onTestFinished(async () => {
    await page.viewport(innerWidth, innerHeight);
  });
  if (pointer === 'touch') {
    await emulateTouchScreen();
  }
}

function ChoosingButton() {
  const [value, setValue] = useState<readonly ChosenFile[]>([]);
  return (
    <>
      <FileField
        presentation="button"
        label="Open…"
        accept={['.csv']}
        count="one"
        value={value}
        onChange={setValue}
      />
      <output>{value.length} chosen</output>
    </>
  );
}

function ChoosingField({accept, count}: {accept: readonly string[]; count: 'one' | 'several'}) {
  const labelId = useId();
  const [value, setValue] = useState<readonly ChosenFile[]>([]);
  return (
    <>
      <span id={labelId}>upload</span>
      <FileField labelId={labelId} accept={accept} count={count} value={value} onChange={setValue} />
    </>
  );
}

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

/** The field, which hands `onReady` the switch of its availability, for a test to flip at once. */
function SwitchedField({
  onChange,
  onReady
}: {
  onChange: (files: readonly File[]) => void;
  onReady: (setIsDisabled: (isDisabled: boolean) => void) => void;
}) {
  const [isDisabled, setIsDisabled] = useState(false);
  useEffect(() => onReady(setIsDisabled), [onReady]);
  return <LaunchesField onChange={onChange} isDisabled={isDisabled} />;
}

/**
 * Drags `files` from outside the page onto `target` and lets go, as a file manager's drag does. A file
 * a script adds to a drag has no file-system entry in Chromium, as one from the device has, so the drag
 * gives it one. `afterDrop` runs as soon as the drop is dispatched, before its files arrive.
 * @sideEffect Dispatches drag events at `target`, and stands in for drag items' entries until the test ends.
 */
async function dropFiles(target: Element, files: readonly File[], afterDrop?: () => void): Promise<void> {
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
    if (type === 'drop') {
      afterDrop?.();
    }
    // Each step lands on a frame of its own, as a real drag's do.
    await new Promise(requestAnimationFrame);
  }
}

function ButtonRow({onChange = () => undefined}: {onChange?: (files: readonly File[]) => void}) {
  return (
    <div>
      <Button>New notebook</Button>
      <FileField
        presentation="button"
        label="Open…"
        accept={['.typerion.md']}
        count="one"
        value={[]}
        onChange={onChange}
      />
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
