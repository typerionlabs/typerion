import {expect, test} from 'vitest';

import {computeRuntimeFilesOrigin, computeSandboxOrigin, readPort} from '#/lib/origins.ts';

/*
 * Tests.
 */

test("a URL's port is the one it names, or HTTP's own when it names none", () => {
  expect(readPort(new URL('http://127.0.0.1:5280/'))).toBe(5280);
  expect(readPort(new URL('http://127.0.0.1/'))).toBe(80);
});

test('on this machine each notebook runs on its own name under localhost, at the next port', () => {
  expect(computeSandboxOrigin('abc', new URL('http://127.0.0.1:5380/drafts/abc/edit'))).toBe(
    'http://abc.localhost:5381'
  );
});

test("on the tailnet every notebook shares the name's next port, by the scheme the app was reached on", () => {
  const appUrl = new URL('https://mac.tail1234.ts.net:5380/drafts/abc/edit');
  expect(computeSandboxOrigin('abc', appUrl)).toBe('https://mac.tail1234.ts.net:5381');
  expect(computeSandboxOrigin('def', appUrl)).toBe('https://mac.tail1234.ts.net:5381');
  expect(computeSandboxOrigin('abc', new URL('http://mac.tail1234.ts.net:5380/'))).toBe(
    'http://mac.tail1234.ts.net:5381'
  );
});

test('the runtime files origin beside the app sits after its sandboxes, so a moved app moves it too', () => {
  expect(computeRuntimeFilesOrigin(5280)).toBe('http://runtime.localhost:5282');
  expect(computeRuntimeFilesOrigin(6000)).toBe('http://runtime.localhost:6002');
});
