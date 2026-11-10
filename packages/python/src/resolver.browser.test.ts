import {expect, test} from 'vite-plus/test';

import {computeSha256} from '#/hash.ts';
import {createPythonPackageResolver} from '#/resolver.ts';

const NATIVE_TEST_TIMEOUT_MS = 90_000;
const MARKDOWN_SHA256 = '355216845c60bd96232cd8d8c40e8f9765cc86f46880e43a8fd22dc1a1a8cab1';
const MDURL_SHA256 = '84008a41e51615a49fc9966191ff91509e3c40b939176e643fd50a5c2196b8f8';
const MICROPIP_SHA256 = 'e2d52886594fd4cd0d0847110a1c34ae0134d3a970eb4496d3b5eb31ee2d8af6';

test(
  'native micropip locks real transitives once per request without installing them or borrowing Wasm bytes',
  async () => {
    const downloads = new Map<string, number>();
    const fetchFile: typeof fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      downloads.set(url, (downloads.get(url) ?? 0) + 1);
      return fetch(input, init);
    };
    const resolver = createPythonPackageResolver(fetchFile);
    expect(downloads.size).toBe(0);

    const [markdown, mdurl, sdk] = await Promise.all([
      resolver.resolve(
        ['markdown-it-py==3.0.0', 'not-a-real-package; python_version < "3"'],
        ['mdurl==0.1.2']
      ),
      resolver.resolve(['mdurl'], ['mdurl==0.1.2']),
      resolver.resolve(['micropip==0.11.1', 'requests==2.33.1'], [])
    ]);
    expect(markdown.wheels.map(({name, version, sha256}) => ({name, version, sha256}))).toEqual([
      {name: 'markdown-it-py', version: '3.0.0', sha256: MARKDOWN_SHA256},
      {name: 'mdurl', version: '0.1.2', sha256: MDURL_SHA256}
    ]);
    expect(markdown.pyodide).toEqual([]);
    expect(mdurl.wheels.map(({name, version, sha256}) => ({name, version, sha256}))).toEqual([
      {name: 'mdurl', version: '0.1.2', sha256: MDURL_SHA256}
    ]);
    expect(sdk.wheels).toEqual([]);
    expect(sdk.pyodide.map(({name}) => name)).toEqual([
      'certifi',
      'charset-normalizer',
      'idna',
      'micropip',
      'requests',
      'urllib3'
    ]);
    expect(sdk.pyodide.find(({name}) => name === 'micropip')).toEqual({
      name: 'micropip',
      version: '0.11.1',
      sha256: MICROPIP_SHA256
    });
    expect(sdk.pyodide.every(({version, sha256}) => version.length > 0 && /^[a-f\d]{64}$/.test(sha256))).toBe(
      true
    );

    // These checks run after later native requests to expose a dangling Wasm view.
    for (const wheel of markdown.wheels) {
      expect(wheel.bytes.buffer).toBeInstanceOf(ArrayBuffer);
      expect(await computeSha256(wheel.bytes, 'hex')).toBe(wheel.sha256);
      expect(downloads.get(wheel.url)).toBe(wheel.name === 'mdurl' ? 2 : 1);
    }

    await expect(resolver.resolve(['markdown-it-py==3.0.0'], ['mdurl==999.0.0'])).rejects.toMatchObject({
      code: 'resolution',
      message: expect.stringContaining('markdown-it-py==3.0.0'),
      cause: expect.anything()
    });
    await expect(resolver.resolve(['not-a-real-package; python_version < "3"'], [])).resolves.toEqual({
      wheels: [],
      pyodide: []
    });
  },
  NATIVE_TEST_TIMEOUT_MS
);
