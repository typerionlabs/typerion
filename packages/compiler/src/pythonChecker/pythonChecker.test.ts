import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import {expect, it} from 'vite-plus/test';

import {loadPythonChecker} from '#/pythonChecker/pythonChecker.ts';

it('Python review: recovers after a successful response fails while its Wasm body is read', async () => {
  const broken = new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new Error('The checker download stopped.'));
      }
    }),
    {headers: {'Content-Type': 'application/wasm'}}
  );
  await expect(loadPythonChecker(broken)).rejects.toThrow();

  const checker = await loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
  const read = readNotebookFile(
    '---\ntyperion: 1\n---\n```py {#producer}\nvalue = 21.0\n__all__ = ["value"]\n```\n'
  );
  if (read.notebook === undefined) {
    throw new Error(`Expected the Python notebook to read, not ${read.problems[0].code}.`);
  }

  expect(await checker.check(read.notebook.cells)).toEqual(
    new Map([['producer', new Map([['value', 'number']])]])
  );
});
