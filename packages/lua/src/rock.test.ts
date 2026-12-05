import {strToU8, zipSync} from 'fflate';
import {expect, it} from 'vitest';

import {readRock} from '#/rock.ts';
import type {FetchFile} from '#/types.ts';

it('provides init aliases and hashes installed Lua files', async () => {
  const spec = `package = 'example'
version = '1.0-1'
build = {
  type = 'builtin',
  modules = { ['example.init'] = 'src/init.lua' },
  install = { lua = { ['example.extra'] = 'src/extra.lua' } }
}`;
  const bytes = zipSync({
    'example-1.0-1.rockspec': strToU8(spec),
    'example/src/init.lua': strToU8('return {}'),
    'example/src/extra.lua': strToU8('return 1')
  });
  const fetchFile: FetchFile = async () => new Response(new Uint8Array(bytes));
  const rock = await readRock('example', '1.0-1', fetchFile);
  expect(rock.modules.example).toBe('example/src/init.lua');
  expect(rock.modules['example.init']).toBe('example/src/init.lua');
  expect(rock.modules['example.extra']).toBe('example/src/extra.lua');
  expect(Object.keys(rock.files)).toEqual(['example/src/extra.lua', 'example/src/init.lua']);
});

it('discovers a flat module in a source tarball', async () => {
  const header = new Uint8Array(512);
  header.set(strToU8('example-1.0/example.lua'));
  header.set(strToU8('00000000010\0'), 124);
  header[156] = 48;
  header.fill(32, 148, 156);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.set(strToU8(`${checksum.toString(8).padStart(6, '0')}\0 `), 148);
  const tar = new Uint8Array(2048);
  tar.set(header);
  tar.set(strToU8('return 1'), 512);
  const bytes = zipSync({
    'example-1.0-1.rockspec': strToU8("package = 'example' version = '1.0-1' build = { type = 'builtin' }"),
    'archive.tar': tar
  });
  const rock = await readRock('example', '1.0-1', async () => new Response(new Uint8Array(bytes)));
  expect(rock.modules).toEqual({example: 'archive.tar/example-1.0/example.lua'});
  expect(Object.keys(rock.files)).toEqual(['archive.tar/example-1.0/example.lua']);
});

it('discovers flat source modules relative to the project root', async () => {
  const source = zipSync({'example-1.0/example.lua': strToU8('return 1')});
  const bytes = zipSync({
    'example-1.0-1.rockspec': strToU8("package = 'example' version = '1.0-1' build = { type = 'builtin' }"),
    'example-1.0.zip': source
  });
  const rock = await readRock('example', '1.0-1', async () => new Response(new Uint8Array(bytes)));
  expect(rock.modules).toEqual({example: 'example-1.0.zip/example-1.0/example.lua'});
  expect(Object.keys(rock.files)).toEqual(['example-1.0.zip/example-1.0/example.lua']);
  expect(rock.sources.get('example-1.0.zip/example-1.0/example.lua')).toBe('return 1');
});

it('discovers modules relative to the declared source directory', async () => {
  const source = zipSync({
    'project/pkg/example.lua': strToU8('return 1'),
    'project/other.lua': strToU8('return 2')
  });
  const bytes = zipSync({
    'example-1.0-1.rockspec': strToU8(
      "package = 'example' version = '1.0-1' source = { dir = 'project/pkg' } build = { type = 'builtin' }"
    ),
    'source.zip': source
  });
  const rock = await readRock('example', '1.0-1', async () => new Response(new Uint8Array(bytes)));
  expect(rock.modules).toEqual({example: 'source.zip/project/pkg/example.lua'});
});

it('resolves explicit modules and installed files only inside the declared source directory', async () => {
  const bytes = zipSync({
    'example-1.0-1.rockspec': strToU8(
      "package='example' version='1.0-1' source={dir='actual'} build={type='builtin',modules={example='example.lua'},install={lua={extra='extra.lua'}}}"
    ),
    'actual/example.lua': strToU8('return "actual"'),
    'actual/extra.lua': strToU8('return "extra"'),
    'unrelated/example.lua': strToU8('return "wrong"'),
    'unrelated/extra.lua': strToU8('return "wrong"')
  });
  const rock = await readRock('example', '1.0-1', async () => new Response(new Uint8Array(bytes)));
  expect(rock.modules).toEqual({example: 'actual/example.lua', extra: 'actual/extra.lua'});
  expect(rock.sources.get('actual/example.lua')).toBe('return "actual"');
});
