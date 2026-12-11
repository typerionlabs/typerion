import {expect, test} from 'vite-plus/test';

import {parseOptions} from '#/options.ts';

/*
 * Tests.
 */

test('with no arguments it serves on its own port and opens a browser', () => {
  expect(parseOptions([])).toEqual({kind: 'serve', port: 5280, browser: 'open', folder: undefined});
});

test('--port moves the app, and --no-open leaves the browser alone, in either order', () => {
  expect(parseOptions(['--no-open', '--port', '6000'])).toEqual({
    kind: 'serve',
    port: 6000,
    browser: 'leave',
    folder: undefined
  });
  expect(parseOptions(['--port', '6000', '--no-open'])).toEqual({
    kind: 'serve',
    port: 6000,
    browser: 'leave',
    folder: undefined
  });
});

test('one argument that is no option names the folder of notebooks, wherever it sits', () => {
  expect(parseOptions(['.'])).toMatchObject({kind: 'serve', port: 5280, folder: '.'});
  expect(parseOptions(['--port', '6000', 'notes'])).toMatchObject({
    kind: 'serve',
    port: 6000,
    folder: 'notes'
  });
});

test.each([
  [['--port'], '--port needs a port.'],
  [['--port', 'abc'], 'It must be a whole number.'],
  [['--port', '0'], 'It must be at least 1.'],
  [['--port', '65534'], 'the next two ports are used too'],
  [['notes', 'more'], 'Unknown argument: more.'],
  [['--open'], 'Unknown argument: --open.'],
  [['--port', '6000', '--port', '6001'], 'Unknown argument: --port.']
])('refuses %j, saying why', (args, reason) => {
  expect(parseOptions(args)).toEqual({kind: 'invalid', reason: expect.stringContaining(reason)});
});
