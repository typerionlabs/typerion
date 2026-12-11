import {expect, test} from 'vite-plus/test';

import {parseOptions} from '#/options.ts';

/*
 * Tests.
 */

test('with no arguments it serves on its own port and opens a browser', () => {
  expect(parseOptions([])).toEqual({kind: 'serve', port: 5280, browser: 'open'});
});

test('--port moves the app, and --no-open leaves the browser alone, in either order', () => {
  expect(parseOptions(['--no-open', '--port', '6000'])).toEqual({
    kind: 'serve',
    port: 6000,
    browser: 'leave'
  });
  expect(parseOptions(['--port', '6000', '--no-open'])).toEqual({
    kind: 'serve',
    port: 6000,
    browser: 'leave'
  });
});

test.each([
  [['--port'], '--port needs a port.'],
  [['--port', 'abc'], 'It must be a whole number.'],
  [['--port', '0'], 'It must be at least 1.'],
  [['--port', '65534'], 'the next two ports are used too'],
  [['notebook.typerion.md'], 'Unknown argument: notebook.typerion.md.'],
  [['--port', '6000', '--port', '6001'], 'Unknown argument: --port.']
])('refuses %j, saying why', (args, reason) => {
  expect(parseOptions(args)).toEqual({kind: 'invalid', reason: expect.stringContaining(reason)});
});
