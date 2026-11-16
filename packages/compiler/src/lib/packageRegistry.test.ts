import {expect, test, vi} from 'vitest';

import {listPackageVersions} from '#/lib/packageRegistry.ts';

/*
 * Tests.
 */

test('offers unique stable npm releases newest first, including scoped names', async () => {
  const fetchFile = vi.fn<typeof fetch>(async () =>
    Response.json({
      versions: [{version: '1.2.0'}, {version: '1.10.0'}, {version: '2.0.0-beta.1'}, {version: '1.2.0'}]
    })
  );
  expect(await listPackageVersions('npm', '@scope/package', fetchFile)).toEqual(['1.10.0', '1.2.0']);
  const request = fetchFile.mock.calls[0]?.[0];
  expect(request).toBeInstanceOf(Request);
  expect((request as Request).url).toContain('%40scope%2Fpackage');
});

test('omits PyPI releases with no artifacts or a prerelease version', async () => {
  const fetchFile = vi.fn<typeof fetch>(async () =>
    Response.json({
      releases: {
        '1.0': [{}],
        '2.0': [],
        '1.1rc1': [{}],
        '1.0.1': [{}]
      }
    })
  );
  expect(await listPackageVersions('pypi', 'example', fetchFile)).toEqual(['1.0.1', '1.0']);
});

test.each([
  {body: {versions: ['1.0.0']}, status: 200, reason: 'invalid release metadata'},
  {body: {versions: []}, status: 200, reason: 'no stable releases'},
  {body: {}, status: 404, reason: 'HTTP 404'},
  {body: {}, status: 503, reason: 'HTTP 503'}
])('refuses $reason without retrying', async ({body, status, reason}) => {
  const fetchFile = vi.fn<typeof fetch>(async () => Response.json(body, {status}));
  await expect(listPackageVersions('npm', 'example', fetchFile)).rejects.toThrow(reason);
  expect(fetchFile).toHaveBeenCalledTimes(1);
});
