import {expect, test} from 'vitest';

import {readLocalRuntimeFilesPort} from '#/server/runtimeFilesServer.ts';

/*
 * Tests.
 */

test('serves the runtime files origin only when it names a port under this machine’s localhost', () => {
  expect(readLocalRuntimeFilesPort('http://runtime.localhost:5392')).toBe(5392);
  expect(readLocalRuntimeFilesPort(undefined)).toBeUndefined();
  expect(readLocalRuntimeFilesPort('')).toBeUndefined();
  expect(readLocalRuntimeFilesPort('https://runtime.example')).toBeUndefined();
  expect(readLocalRuntimeFilesPort('http://runtime.localhost')).toBeUndefined();
  expect(readLocalRuntimeFilesPort('http://localhost.example:5392')).toBeUndefined();
});
