import {createRef} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {FileTrigger} from '#/FileTrigger.tsx';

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
    <FileTrigger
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
  await render(<FileTrigger accept={['.csv']} count="one" inputRef={input} isDisabled />);

  expect(input.current!.disabled).toBe(true);
});

test('a disabled trigger disables its button and hears no files, and enabled its button opens the picker', async () => {
  const input = createRef<HTMLInputElement>();
  const onSelect = vi.fn();
  const opened = vi.fn((event: Event) => event.preventDefault());
  const screen = await render(
    <FileTrigger accept={['.csv']} count="one" inputRef={input} onSelect={onSelect} isDisabled>
      <Button>Import</Button>
    </FileTrigger>
  );
  input.current!.addEventListener('click', opened);

  const button = screen.getByRole('button', {name: 'Import'});
  await expect.element(button).toBeDisabled();
  await userEvent.upload(input.current!, TABLE);
  expect(onSelect).not.toHaveBeenCalled();

  await screen.rerender(
    <FileTrigger accept={['.csv']} count="one" inputRef={input} onSelect={onSelect}>
      <Button>Import</Button>
    </FileTrigger>
  );
  await userEvent.click(button);
  expect(opened).toHaveBeenCalledOnce();
});
