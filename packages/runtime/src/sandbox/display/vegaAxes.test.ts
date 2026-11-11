import {expect, test, vi} from 'vite-plus/test';

const library = vi.hoisted(() => ({load: vi.fn()}));
vi.mock('#/sandbox/display/vegaLibrary.ts', () => ({
  HOVER_NUMBER_FORMAT: 'test',
  loadVegaEmbed: library.load,
  readVegaLite: vi.fn(),
  readVegaViewClass: vi.fn()
}));

import {computeVegaAxes} from '#/sandbox/display/vegaAxes.ts';

test('aborting axis discovery settles a pending library wait', async () => {
  const pending = new Promise<never>(() => {});
  library.load.mockReturnValue(pending);
  const controller = new AbortController();
  const discovery = computeVegaAxes('{"mark":"point"}', ['x'], controller.signal);
  const reason = new Error('stopped');
  controller.abort(reason);
  await expect(discovery).rejects.toBe(reason);
});
