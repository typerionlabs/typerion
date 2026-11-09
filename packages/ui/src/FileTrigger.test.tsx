import {createRef} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {FileTrigger} from '#/FileTrigger.tsx';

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
  const file = new File(['name,count\nmilo,1'], 'observations.csv', {type: 'text/csv'});
  await userEvent.upload(input.current!, file);
  input.current!.addEventListener('click', event => event.preventDefault(), {once: true});
  input.current!.click();
  expect(input.current!.value).toBe('');
  expect(input.current!.files).toHaveLength(0);
  expect(received.selections).toBe(1);
  expect(await received.files[0]?.text()).toBe('name,count\nmilo,1');
  await userEvent.upload(input.current!, file);
  expect(received.selections).toBe(2);
  expect(await received.files[0]?.text()).toBe('name,count\nmilo,1');
});
