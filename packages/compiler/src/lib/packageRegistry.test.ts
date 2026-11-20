import {expect, test, vi} from 'vitest';

import {findPackageVersions, listPackageVersions} from '#/lib/packageRegistry.ts';

vi.mock('@typerionlabs/python/distribution', () => ({
  readPyodideDistribution: async () => ({
    packages: new Map([['numpy', {name: 'numpy', version: '2.4.0'}]])
  })
}));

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
  {body: {versions: []}, status: 200, reason: 'example has no stable release on npm.'},
  {body: {}, status: 404, reason: 'npm has no package named example.'},
  {body: {}, status: 503, reason: 'Could not list versions of example. The registry answered HTTP 503.'}
])('refuses $reason without retrying', async ({body, status, reason}) => {
  const fetchFile = vi.fn<typeof fetch>(async () => Response.json(body, {status}));
  await expect(listPackageVersions('npm', 'example', fetchFile)).rejects.toThrow(reason);
  expect(fetchFile).toHaveBeenCalledTimes(1);
});

test('names PyPI when it holds no package of that name', async () => {
  const fetchFile = vi.fn<typeof fetch>(async () => Response.json({}, {status: 404}));
  await expect(listPackageVersions('pypi', 'nmupy', fetchFile)).rejects.toThrow(
    'PyPI has no package named nmupy.'
  );
});

test('normalizes a Python distribution name before looking up versions', async () => {
  const fetchFile = vi.fn<typeof fetch>(async () => Response.json({releases: {'1.0.0': [{}]}}));
  await expect(findPackageVersions('pypi', ' My_Project.Name ', fetchFile)).resolves.toEqual({
    name: 'my-project-name',
    versions: ['1.0.0']
  });
});

test('refuses a package supplied by the pinned Python distribution', async () => {
  await expect(findPackageVersions('pypi', 'NumPy')).rejects.toThrow('comes with Typerion');
});

test.each(['example@1.0.0', 'example/subpath', '', '../example'])(
  'refuses an npm import path rather than a package: %s',
  async name => {
    await expect(findPackageVersions('npm', name)).rejects.toThrow('Enter a package name');
  }
);
