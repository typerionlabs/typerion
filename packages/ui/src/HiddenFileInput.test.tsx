import {createRef} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {HiddenFileInput} from '#/HiddenFileInput.tsx';

/*
 * Constants.
 */

const TABLE = new File(['name,count\nmilo,1'], 'observations.csv', {type: 'text/csv'});

/*
 * Tests.
 */

test('a composite receives chosen bytes and clears the native selection before a same-file repick', async () => {
  const input = createRef<HTMLInputElement>();
  const received: {files: readonly File[]; selections: number} = {files: [], selections: 0};
  await render(
    <HiddenFileInput
      accept={['.csv']}
      count="one"
      inputRef={input}
      onSelect={files => {
        received.files = files;
        received.selections += 1;
      }}
    />
  );
  await userEvent.upload(input.current!, TABLE);
  input.current!.addEventListener('click', event => event.preventDefault(), {once: true});
  input.current!.click();
  expect(input.current!.value).toBe('');
  expect(input.current!.files).toHaveLength(0);
  expect(received.selections).toBe(1);
  expect(await received.files[0]?.text()).toBe('name,count\nmilo,1');
  await userEvent.upload(input.current!, TABLE);
  expect(received.selections).toBe(2);
  expect(await received.files[0]?.text()).toBe('name,count\nmilo,1');
});

test('a disabled composite needs no callback, and its native input is disabled', async () => {
  const input = createRef<HTMLInputElement>();
  await render(<HiddenFileInput accept={['.csv']} count="one" inputRef={input} isDisabled />);

  expect(input.current!.disabled).toBe(true);
});

test('a pick from a dialog opened before disabling and enabling is not taken', async () => {
  const input = createRef<HTMLInputElement>();
  const onSelect = vi.fn();
  const trigger = (availability: 'enabled' | 'disabled') => (
    <HiddenFileInput
      accept={['.csv']}
      count="one"
      inputRef={input}
      onSelect={onSelect}
      isDisabled={availability === 'disabled'}
    />
  );
  const screen = await render(trigger('enabled'));
  watchDialogOpens(input.current!);

  input.current!.click();
  await screen.rerender(trigger('disabled'));
  await screen.rerender(trigger('enabled'));
  await userEvent.upload(input.current!, TABLE);
  expect(onSelect).not.toHaveBeenCalled();

  input.current!.click();
  await userEvent.upload(input.current!, TABLE);
  expect(onSelect).toHaveBeenCalledOnce();
});

/*
 * Helpers.
 */

/**
 * Whether each click on `input` came refused, in order. Each click is then refused here too, so the test
 * opens no real dialog.
 * @sideEffect Listens for clicks on `input`.
 */
function watchDialogOpens(input: HTMLInputElement): boolean[] {
  const refused: boolean[] = [];
  input.addEventListener('click', event => {
    refused.push(event.defaultPrevented);
    event.preventDefault();
  });
  return refused;
}
