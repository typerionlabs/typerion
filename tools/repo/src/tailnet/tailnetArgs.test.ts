import {expect, test} from 'vitest';

import {parseTailnetArgs} from '#/tailnet/tailnetArgs.ts';

/*
 * Tests.
 */

test('a dev command serves this machine alone unless `--tailscale` asks for the tailnet too', () => {
  expect(parseTailnetArgs([])).toBe('loopback');
  expect(parseTailnetArgs(['--tailscale'])).toBe('tailnet');
});

test('any other argument throws, naming it', () => {
  for (const arg of ['--no-tailnet', '--tailscales', 'tailscale']) {
    expect(() => parseTailnetArgs([arg]), arg).toThrow(arg);
  }
});
