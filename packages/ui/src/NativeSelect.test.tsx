import '#/index.css';
import axe from 'axe-core';
import {act, useState} from 'react';
import {hydrateRoot} from 'react-dom/client';
import type {Root} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {EARLY_INPUT_SCRIPT} from '#/earlyInput.ts';
import {renderOnServer} from '#/hydration.fixture.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';
import {NativeSelect, VersionSelect} from '#/NativeSelect.tsx';

/*
 * Constants.
 */

const SCALES = [
  {value: 'linear', label: 'Linear'},
  {value: 'log', label: 'Logarithmic'}
] as const;

/*
 * Tests.
 */

afterEach(async () => {
  vi.useRealTimers();
  await emulateReaderMode('light');
});

test('a menu takes keyboard focus by its label and reports the chosen value', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <NativeSelect label="Scale" value="linear" onChange={onChange} options={SCALES} />
  );
  const select = screen.getByRole('combobox', {name: 'Scale'});

  await userEvent.keyboard('{Tab}');
  await expect.element(select).toHaveFocus();
  await userEvent.selectOptions(select, 'log');

  expect(onChange).toHaveBeenCalledWith('log');
});

test('a menu draws only its chosen option, even in forced colors', async () => {
  await emulateReaderMode('forced colors');
  const screen = await render(
    <NativeSelect label="Scale" value="log" onChange={() => undefined} options={SCALES} />
  );
  const select = screen.getByRole('combobox', {name: 'Scale'}).element();

  expect(getComputedStyle(select).webkitTextFillColor).toBe('rgba(0, 0, 0, 0)');
  await expect.element(screen.getByText('Logarithmic', {exact: true}).last()).toBeVisible();
});

test('a menu whose value is none of its options says so', async () => {
  await expect(
    render(<NativeSelect label="Scale" value="cube" onChange={() => undefined} options={SCALES} />)
  ).rejects.toThrow('"cube" is none of the options of the menu "Scale".');
});

test('a pick made before the page hydrates survives hydration', async () => {
  const headScript = document.createElement('script');
  headScript.textContent = EARLY_INPUT_SCRIPT;
  document.head.append(headScript);
  const container = document.createElement('div');
  container.innerHTML = renderToString(<ScaleMenu />);
  document.body.append(container);
  const select = container.querySelector('select') ?? fail('The server rendered no menu.');

  await userEvent.selectOptions(select, 'log');
  const root = await hydrate(container);

  await expect.element(page.elementLocator(select)).toHaveValue('log');
  // The words the menu draws over the platform's, which only React writes.
  expect(select.nextElementSibling?.textContent).toBe('Logarithmic');
  await act(async () => root.unmount());
  container.remove();
});

test('a pick recorded before disabled hydration is discarded and never replayed on enabling', async () => {
  const onChange = vi.fn();
  function Page() {
    const [isDisabled, setDisabled] = useState(true);
    const [value, setValue] = useState('linear');
    return (
      <>
        <NativeSelect
          label="Scale"
          value={value}
          onChange={next => {
            onChange(next);
            setValue(next);
          }}
          options={SCALES}
          isDisabled={isDisabled}
        />
        <button onClick={() => setDisabled(false)}>Enable</button>
      </>
    );
  }
  const server = renderOnServer(<Page />);
  const select = page.getByRole('combobox', {name: 'Scale'}).element() as HTMLSelectElement;
  select.disabled = false;
  await userEvent.selectOptions(select, 'log');
  select.disabled = true;

  await server.hydrate();
  expect(onChange).not.toHaveBeenCalled();
  expect(select.nextElementSibling?.textContent).toBe('Linear');
  await userEvent.click(page.getByRole('button', {name: 'Enable'}));
  await expect.element(page.elementLocator(select)).toHaveValue('linear');
  expect(onChange).not.toHaveBeenCalled();
});

test('a version picker ignores focus and a passing pointer, and keeps its box through pending and ready', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  const onIntent = vi.fn();
  const onChange = vi.fn();
  const props = {
    label: 'Version of three',
    value: '1.0.0',
    options: [{value: '1.0.0', label: '1.0.0'}],
    isReady: false,
    isPending: false,
    descriptionId: 'version-description',
    onIntent,
    onChange
  };
  const screen = await render(
    <>
      <VersionSelect {...props} />
      <p id="version-description">Used in scene</p>
    </>
  );
  const select = screen.getByRole('combobox', {name: 'Version of three'});
  const before = select.element().getBoundingClientRect().toJSON();
  await userEvent.keyboard('{Tab}');
  expect(onIntent).not.toHaveBeenCalled();
  await userEvent.hover(select);
  await vi.advanceTimersByTimeAsync(100);
  await userEvent.hover(screen.getByText('Used in scene'));
  await vi.advanceTimersByTimeAsync(200);
  expect(onIntent).not.toHaveBeenCalled();
  await userEvent.hover(select);
  await vi.advanceTimersByTimeAsync(200);
  expect(onIntent).toHaveBeenCalledExactlyOnceWith('hover');
  await userEvent.keyboard('{Enter}');
  expect(onIntent).toHaveBeenLastCalledWith('press');
  await screen.rerender(
    <>
      <VersionSelect {...props} isPending />
      <p id="version-description">Used in scene</p>
    </>
  );
  await expect.element(select).toHaveAttribute('aria-busy', 'true');
  expect(select.element().getBoundingClientRect().toJSON()).toEqual(before);
  await screen.rerender(
    <>
      <VersionSelect
        {...props}
        isReady
        options={[...props.options, {value: '123.456.789', label: '123.456.789'}]}
      />
      <p id="version-description">Used in scene</p>
    </>
  );
  expect(select.element().getBoundingClientRect().toJSON()).toEqual(before);
  await userEvent.selectOptions(select, '123.456.789');
  expect(onChange).toHaveBeenCalledExactlyOnceWith('123.456.789');
  vi.useRealTimers();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

/*
 * Helpers.
 */

/** A menu that keeps the value it's given, as a page does. */
function ScaleMenu() {
  const [scale, setScale] = useState('linear');
  return <NativeSelect label="Scale" value={scale} onChange={setScale} options={SCALES} />;
}

/**
 * Hydrates the server's markup in `container` with React, and waits for its effects.
 * @sideEffect Hydrates `container`.
 */
async function hydrate(container: HTMLElement): Promise<Root> {
  return act(async () => hydrateRoot(container, <ScaleMenu />));
}

function fail(message: string): never {
  throw new Error(message);
}
