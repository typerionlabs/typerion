import {describe, expect, test, vi} from 'vite-plus/test';

import {
  fetchPackageIndex,
  listArchiveNames,
  readDescription,
  PACKAGE_INDEX_URL,
  readPackageIndex
} from '#/sandbox/r/rPackages.ts';

/*
 * Tests.
 */

describe('readPackageIndex and readDescription', () => {
  test("leaves out an entry whose name or version isn't R's own shape, since both go into archive URLs", () => {
    const index = [
      'Package: glue\nVersion: 1.8.1',
      'Package: evil\nVersion: 1.0/../../x',
      'Package: ../evil\nVersion: 1.0',
      'Package: cli\nVersion: 3.6-5'
    ].join('\n\n');

    expect([...readPackageIndex(index).keys()]).toEqual(['glue', 'cli']);
  });

  test("read the index's versions, and what a package's own description says it needs", () => {
    expect(readPackageIndex('Package: glue\nVersion: 1.8.1\n\nPackage: cli\nVersion: 3.6.5')).toEqual(
      new Map([
        ['glue', '1.8.1'],
        ['cli', '3.6.5']
      ])
    );
    expect(
      readDescription(
        [
          'Package: lifecycle',
          'Version: 1.0.4',
          'Authors@R: c(',
          '    person("Lionel", "Henry"))',
          'Depends: R (>= 3.6)',
          'Imports: cli (>= 3.4.0), glue, rlang (>= 1.1.0),',
          '        utils, cell.tools',
          'LinkingTo: cpp11'
        ].join('\n')
      )
    ).toEqual({name: 'lifecycle', version: '1.0.4', needs: ['cli', 'glue', 'rlang', 'cell.tools']});
  });
});

describe('listArchiveNames', () => {
  test('names an archive by the version as written and with its last dot a dash', () => {
    expect(listArchiveNames('zoo', '1.8.14')).toEqual(['zoo_1.8.14.tgz', 'zoo_1.8-14.tgz']);
    expect(listArchiveNames('glue', '1')).toEqual(['glue_1.tgz']);
  });
});

describe('fetchPackageIndex', () => {
  test("reads package versions from webR's gzipped index at the run's own address", async () => {
    const signal = new AbortController().signal;
    const fetchFile = vi.fn<typeof fetch>(
      async () => new Response(await gzip('Package: glue\nVersion: 1.8.1\n\nPackage: dplyr\nVersion: 1.1.4'))
    );

    expect(await fetchPackageIndex(fetchFile, signal)).toEqual(
      new Map([
        ['glue', '1.8.1'],
        ['dplyr', '1.1.4']
      ])
    );
    expect(fetchFile).toHaveBeenCalledWith(PACKAGE_INDEX_URL, {signal});
  });

  test('throws, naming the status, when the repository refuses', async () => {
    const fetchFile = vi.fn<typeof fetch>(async () => new Response('', {status: 503}));

    await expect(fetchPackageIndex(fetchFile, new AbortController().signal)).rejects.toThrow('503');
  });
});

/*
 * Helpers.
 */

async function gzip(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
