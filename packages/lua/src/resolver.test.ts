import {strToU8, zipSync} from 'fflate';
import {describe, expect, it} from 'vitest';

import {createLuaPackageResolver, listLuaPackageVersions, loadLuaPackageFiles} from '#/index.ts';
import type {FetchFile, PinnedFileStore} from '#/types.ts';
import {compareVersions, matchesVersion} from '#/versions.ts';

const encoder = new TextEncoder();
const manifest = `repository = {
  alpha = { ['1.0-1'] = { { arch = 'src' } }, ['2.0-1'] = { { arch = 'src' } } },
  beta = { ['1.0-1'] = { { arch = 'src' } }, ['2.0-1'] = { { arch = 'src' } } },
  native = { ['1.0-1'] = { { arch = 'src' } } }
}`;

function archive(name: string, version: string, dependencies: string, module: string): Uint8Array {
  const spec = `package = '${name}'\nversion = '${version}'\ndependencies = { ${dependencies} }\nbuild = { type = 'builtin', modules = { ${module} } }`;
  return zipSync({
    [`${name}-${version}.rockspec`]: strToU8(spec),
    [`${name}/rockspecs/${name}-${version}.rockspec`]: strToU8('source repository template'),
    [`${name}/src/${name}.lua`]: strToU8(`return '${name}'`)
  });
}

function fixtureFetch(): {
  fetchFile: FetchFile;
  requests: string[];
  files: Readonly<Record<string, Uint8Array>>;
} {
  const files: Record<string, Uint8Array> = {
    'manifest-5.4': encoder.encode(manifest),
    'alpha-1.0-1.src.rock': archive(
      'alpha',
      '1.0-1',
      "'lua >= 5.1', 'beta < 2.0'",
      "alpha = 'src/alpha.lua'"
    ),
    'alpha-2.0-1.src.rock': archive('alpha', '2.0-1', "'beta >= 2.0'", "alpha = 'src/alpha.lua'"),
    'beta-1.0-1.src.rock': archive('beta', '1.0-1', '', "beta = 'src/beta.lua'"),
    'beta-2.0-1.src.rock': archive('beta', '2.0-1', '', "beta = 'src/beta.lua'"),
    'native-1.0-1.src.rock': archive('native', '1.0-1', '', "native = { 'native.c' }")
  };
  const requests: string[] = [];
  const fetchFile: FetchFile = async input => {
    const path = (input instanceof Request ? input.url : String(input)).split('/').at(-1)!;
    requests.push(path);
    const data = files[path];
    return data ? new Response(new Uint8Array(data)) : new Response(null, {status: 404});
  };
  return {fetchFile, requests, files};
}

function memoryStore(): PinnedFileStore & {files: Map<string, Uint8Array>} {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    read: async sha256 => files.get(sha256),
    write: async (sha256, bytes) => {
      files.set(sha256, bytes);
    }
  };
}

describe('LuaRocks versions', () => {
  it('uses LuaRocks prefix and prerelease rules', () => {
    expect(matchesVersion('1.2.8-1', '~> 1.2')).toBe(true);
    expect(matchesVersion('1.3-1', '~> 1.2')).toBe(false);
    expect(compareVersions('1.0rc1-1', '1.0-1')).toBeLessThan(0);
    expect(compareVersions('1.0dev-1', '1.0-1')).toBeGreaterThan(0);
  });
});

describe('LuaRocks resolution', () => {
  it('pins a compatible transitive closure and reuses it without metadata resolution', async () => {
    const fixture = fixtureFetch();
    const resolver = createLuaPackageResolver(fixture.fetchFile);
    const first = await resolver.prepare({
      packages: {luarocks: {alpha: {version: '1.0-1', sha256: undefined}}},
      resolved: {}
    });
    expect(first.resolved.beta?.version).toBe('1.0-1');
    expect(first.sources.map(source => source.name)).toEqual(['alpha', 'beta']);
    const reopened = createLuaPackageResolver(fixture.fetchFile);
    fixture.requests.length = 0;
    await reopened.prepare({packages: {luarocks: first.packages}, resolved: {luarocks: first.resolved}});
    expect(fixture.requests).not.toContain('manifest-5.4');
  });

  it('uses only a complete matching lock under the locked policy', async () => {
    const fixture = fixtureFetch();
    const resolver = createLuaPackageResolver(fixture.fetchFile);
    const first = await resolver.prepare({
      packages: {luarocks: {alpha: {version: '1.0-1', sha256: undefined}}},
      resolved: {}
    });
    const second = await resolver.prepare({
      packages: {luarocks: {alpha: {version: '2.0-1', sha256: undefined}}},
      resolved: {}
    });
    const reopened = createLuaPackageResolver(fixture.fetchFile);
    fixture.requests.length = 0;
    const reused = await reopened.prepare(
      {packages: {luarocks: first.packages}, resolved: {luarocks: first.resolved}},
      'locked'
    );
    expect(reused.sources).toEqual(first.sources);
    expect(fixture.requests).not.toContain('manifest-5.4');

    fixture.requests.length = 0;
    await expect(
      reopened.prepare(
        {packages: {luarocks: second.packages}, resolved: {luarocks: first.resolved}},
        'locked'
      )
    ).rejects.toThrow();
    expect(fixture.requests).toEqual([]);

    await expect(
      reopened.prepare({packages: {luarocks: {}}, resolved: {luarocks: first.resolved}}, 'locked')
    ).rejects.toThrow();
    await expect(
      reopened.prepare(
        {
          packages: {luarocks: {alpha: {...first.packages.alpha!, lua: undefined}}},
          resolved: {luarocks: first.resolved}
        },
        'locked'
      )
    ).rejects.toThrow();
    expect(fixture.requests).toEqual([]);
  });

  it('backtracks when another root conflicts with a transitive dependency', async () => {
    const fixture = fixtureFetch();
    const resolver = createLuaPackageResolver(fixture.fetchFile);
    const result = await resolver.prepare({
      packages: {
        luarocks: {
          alpha: {version: '>= 1.0', sha256: undefined},
          beta: {version: '1.0-1', sha256: undefined}
        }
      },
      resolved: {}
    });
    expect(result.resolved.alpha?.version).toBe('1.0-1');
    expect(result.resolved.beta?.version).toBe('1.0-1');
  });

  it('refuses native modules at pin time', async () => {
    const fixture = fixtureFetch();
    const resolver = createLuaPackageResolver(fixture.fetchFile);
    await expect(
      resolver.prepare({packages: {luarocks: {native: {version: '1.0-1', sha256: undefined}}}, resolved: {}})
    ).rejects.toThrow('compiled C code');
  });

  it('names only the failing root after a working package was already pinned', async () => {
    const {fetchFile} = fixtureFetch();
    const resolver = createLuaPackageResolver(fetchFile);
    const first = await resolver.prepare({
      packages: {luarocks: {alpha: {version: '1.0-1', sha256: undefined}}},
      resolved: {}
    });
    const failure = await resolver
      .prepare({
        packages: {
          luarocks: {...first.packages, native: {version: '1.0-1', sha256: undefined}}
        },
        resolved: {luarocks: first.resolved}
      })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    const message = (failure as Error).message;
    expect(message).toMatch(/^Could not resolve LuaRocks native: 1\.0-1:/);
    expect(message).not.toContain('LuaRocks alpha:');
    expect(message.match(/Could not resolve LuaRocks/g)).toHaveLength(1);
  });

  it('rejects an incompatible saved dependency despite valid archive and file hashes', async () => {
    const fixture = fixtureFetch();
    const resolver = createLuaPackageResolver(fixture.fetchFile);
    const alpha = await resolver.prepare({
      packages: {luarocks: {alpha: {version: '1.0-1', sha256: undefined}}},
      resolved: {}
    });
    const beta = await resolver.prepare({
      packages: {luarocks: {beta: {version: '2.0-1', sha256: undefined}}},
      resolved: {}
    });
    const environment = [...alpha.environment.filter(pin => pin.name === 'alpha'), ...beta.environment];
    await expect(loadLuaPackageFiles(environment, fixture.fetchFile)).rejects.toThrow(
      'alpha requires beta < 2.0'
    );
  });

  it('checks every locked file even when no module points to it', async () => {
    const fixture = fixtureFetch();
    const resolver = createLuaPackageResolver(fixture.fetchFile);
    const result = await resolver.prepare({
      packages: {luarocks: {alpha: {version: '1.0-1', sha256: undefined}}},
      resolved: {}
    });
    const first = result.environment[0]!;
    const altered = {
      ...first,
      lua: {...first.lua, files: {...first.lua.files, 'missing.lua': '0'.repeat(64)}}
    };
    await expect(loadLuaPackageFiles([altered], fixture.fetchFile)).rejects.toThrow(
      'file missing.lua SHA-256'
    );
  });

  it('reads pinned archives from its store, and downloads again for bytes that miss the pin', async () => {
    const fixture = fixtureFetch();
    const store = memoryStore();
    const first = await createLuaPackageResolver(fixture.fetchFile, store).prepare({
      packages: {luarocks: {alpha: {version: '1.0-1', sha256: undefined}}},
      resolved: {}
    });
    const lock = {packages: {luarocks: first.packages}, resolved: {luarocks: first.resolved}};
    expect([...store.files.keys()].toSorted()).toEqual(first.environment.map(pin => pin.sha256).toSorted());
    fixture.requests.length = 0;
    const warm = await createLuaPackageResolver(fixture.fetchFile, store).prepare(lock, 'locked');
    expect(fixture.requests).toEqual([]);
    expect(warm.sources).toEqual(first.sources);

    const alpha = first.resolved.alpha!.sha256!;
    store.files.set(alpha, encoder.encode('tampered'));
    const repaired = await createLuaPackageResolver(fixture.fetchFile, store).prepare(lock, 'locked');
    expect(fixture.requests).toEqual(['alpha-1.0-1.src.rock']);
    expect(repaired.sources).toEqual(first.sources);
    expect(store.files.get(alpha)).toEqual(fixture.files['alpha-1.0-1.src.rock']);
  });

  it('rejects invented module providers despite a valid archive and file hash', async () => {
    const fixture = fixtureFetch();
    const result = await createLuaPackageResolver(fixture.fetchFile).prepare({
      packages: {luarocks: {alpha: {version: '1.0-1', sha256: undefined}}},
      resolved: {}
    });
    const pin = result.environment[0]!;
    const path = Object.values(pin.lua.modules)[0]!;
    const forged = {...pin, lua: {...pin.lua, modules: {...pin.lua.modules, forged: path}}};
    await expect(loadLuaPackageFiles([forged], fixture.fetchFile)).rejects.toThrow(
      'installed files or module providers do not match the lock'
    );
  });
});

it('says LuaRocks has no package named one its manifest lacks, as the other registries say it', async () => {
  const {fetchFile} = fixtureFetch();
  expect(await listLuaPackageVersions('alpha', fetchFile)).toEqual(['2.0-1', '1.0-1']);
  await expect(listLuaPackageVersions('luafoo-nonexistent-rock', fetchFile)).rejects.toThrow(
    'LuaRocks has no package named luafoo-nonexistent-rock.'
  );
});
