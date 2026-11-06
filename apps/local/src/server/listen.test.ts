import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';

import {expect, test} from 'vitest';

import {close, listen} from '#/server/listen.ts';

/*
 * Tests.
 */

test('a taken port fails naming the port and --port, rather than moving', async () => {
  const holder = createServer();
  await listen(holder, 0, '127.0.0.1', 'a holder');
  const {port} = holder.address() as AddressInfo;
  const second = createServer();

  await expect(listen(second, port, '127.0.0.1', 'its sandboxes')).rejects.toThrow(
    `Port ${port} is taken, so Typerion can't serve its sandboxes. Pass --port to use another.`
  );
  await close(holder);
});
