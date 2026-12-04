import {expect, onTestFinished, test} from 'vite-plus/test';

import {disposers, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';

/*
 * Tests.
 */

test('console inspections and group labels reach the cell as text', async () => {
  const runtime = startRuntime();
  onTestFinished(() => {
    for (const dispose of disposers) {
      dispose();
    }
  });
  await runAndWait(runtime, [
    {
      name: 'inspect',
      javascript: `console.table([{count: 3}], ['count']);
console.dir({answer: 42}, {depth: 0});
console.dirxml('element');
console.group('details');
console.groupCollapsed('more details');
console.groupEnd();
console.groupEnd();`
    }
  ]);
  expect(runtime.messages.flatMap(message => (message.type === 'cell-log' ? message.entries : []))).toEqual([
    {level: 'log', text: '[{count: 3}]'},
    {level: 'log', text: '{answer: 42}'},
    {level: 'log', text: 'element'},
    {level: 'log', text: 'details'},
    {level: 'log', text: 'more details'}
  ]);
});
