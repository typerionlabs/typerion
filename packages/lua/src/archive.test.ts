import {createTestAssetCache} from '@typerionlabs/config/testAssets';
import {gzipSync, strToU8, zipSync} from 'fflate';
import {expect, it} from 'vitest';

import {extractArchive} from '#/archive.ts';

it('extracts files from a source tarball inside a rock', () => {
  const header = new Uint8Array(512);
  header.set(strToU8('project/src/example.lua'), 0);
  header.set(strToU8('00000000006\0'), 124);
  header[156] = 48;
  const tar = new Uint8Array(2048);
  tar.set(header);
  tar.set(strToU8('return'), 512);
  const files = extractArchive(zipSync({'source.tar.gz': gzipSync(tar)}));
  expect(new TextDecoder().decode(files.get('source.tar.gz/project/src/example.lua'))).toBe('return');
});

it('rejects traversal in nested tar paths', () => {
  const header = new Uint8Array(512);
  header.set(strToU8('../outside.lua'), 0);
  header.set(strToU8('00000000000\0'), 124);
  header[156] = 48;
  const tar = new Uint8Array(1536);
  tar.set(header);
  expect(() => extractArchive(zipSync({'source.tar': tar}))).toThrow('Unsafe LuaRocks archive path');
});

it('extracts one nested source zip layer and rejects traversal', () => {
  const source = zipSync({'project/example.lua': strToU8('return 1')});
  const files = extractArchive(zipSync({'source.zip': source}));
  expect(new TextDecoder().decode(files.get('source.zip/project/example.lua'))).toBe('return 1');
  const unsafe = zipSync({'../outside.lua': strToU8('return 1')});
  expect(() => extractArchive(zipSync({'source.zip': unsafe}))).toThrow('Unsafe LuaRocks archive path');
  const duplicate = zipSync({'./example.lua': strToU8('first'), 'example.lua': strToU8('second')});
  expect(() => extractArchive(zipSync({'source.zip': duplicate}))).toThrow('Duplicate LuaRocks archive path');
});

it('extracts inspect 3.1.1-0 from the dependency cache', async () => {
  const cache = createTestAssetCache();
  const {body} = await cache.read(
    'https://cdn.jsdelivr.net/gh/rocks-moonscript-org/moonrocks-mirror@master/inspect-3.1.1-0.src.rock'
  );
  const files = extractArchive(new Uint8Array(body));
  expect(new TextDecoder().decode(files.get('v3.1.1.tar.gz/inspect.lua-3.1.1/inspect.lua'))).toContain(
    'local inspect'
  );
});

it('skips global pax metadata without losing following files', () => {
  const files = extractTar([
    {name: 'pax_global_header', type: 'g', contents: pax('comment', 'source')},
    {name: 'src/', type: '5'},
    {name: 'src/example.lua', contents: 'return 1'}
  ]);
  expect([...files.keys()]).toEqual(['source.tar/src/example.lua']);
  expect(new TextDecoder().decode(files.get('source.tar/src/example.lua'))).toBe('return 1');
});

it('applies a pax path and size to only the following file', () => {
  const path = `${'long-directory/'.repeat(12)}example.lua`;
  const contents = 'a'.repeat(600);
  const files = extractTar([
    {name: 'pax', type: 'x', contents: pax('path', path) + pax('size', String(contents.length))},
    {name: 'short.lua', contents, headerSize: 1},
    {name: 'next.lua', contents: 'return 2'}
  ]);
  expect([...files.keys()]).toEqual([`source.tar/${path}`, 'source.tar/next.lua']);
  expect(new TextDecoder().decode(files.get(`source.tar/${path}`))).toBe(contents);
  expect(new TextDecoder().decode(files.get('source.tar/next.lua'))).toBe('return 2');
});

it('applies GNU long names to only the following file', () => {
  const path = `${'long-directory/'.repeat(12)}example.lua`;
  const files = extractTar([
    {name: '././@LongLink', type: 'L', contents: `${path}\0`},
    {name: 'short.lua', contents: 'return 1'},
    {name: 'next.lua', contents: 'return 2'}
  ]);
  expect([...files.keys()]).toEqual([`source.tar/${path}`, 'source.tar/next.lua']);
  expect(new TextDecoder().decode(files.get(`source.tar/${path}`))).toBe('return 1');
});

it.each(['1', '2', '3', '4', '6', '7', 'K', 'S'])('refuses unrepresentable tar entry type %s', type => {
  expect(() => extractTar([{name: 'example.lua', type, contents: 'target.lua'}])).toThrow(
    `Unsupported LuaRocks tar entry type ${type}.`
  );
});

it.each(['x', 'L'])('validates extended paths from %s headers', type => {
  const contents = type === 'x' ? pax('path', '../outside.lua') : '../outside.lua\0';
  expect(() =>
    extractTar([
      {name: 'metadata', type, contents},
      {name: 'safe.lua', contents: 'return 1'}
    ])
  ).toThrow('Unsafe LuaRocks archive path: ../outside.lua');
});

it('rejects duplicate extended paths', () => {
  expect(() =>
    extractTar([
      {name: 'same.lua', contents: 'first'},
      {name: 'pax', type: 'x', contents: pax('path', 'same.lua')},
      {name: 'other.lua', contents: 'second'}
    ])
  ).toThrow('Duplicate LuaRocks archive path: same.lua');
});

it.each(['0 path=x\n', '999 path=x\n', '12 path=x', pax('GNU.sparse.size', '1')])(
  'refuses malformed or sparse pax metadata %s',
  contents => {
    expect(() =>
      extractTar([
        {name: 'pax', type: 'x', contents},
        {name: 'example.lua', contents: 'return 1'}
      ])
    ).toThrow('Unsupported LuaRocks tar entry type x.');
  }
);

it.each(['-1', '1.5', '9007199254740992'])('refuses invalid pax size %s', size => {
  expect(() =>
    extractTar([
      {name: 'pax', type: 'x', contents: pax('size', size)},
      {name: 'example.lua', contents: 'return 1'}
    ])
  ).toThrow('Unsupported LuaRocks tar file size.');
});

function pax(key: string, value: string): string {
  const record = ` ${key}=${value}\n`;
  const length = strToU8(record).length;
  const digits = String(length + String(length).length).length;
  const size = length + String(length + digits).length;
  return `${size}${record}`;
}

function extractTar(
  entries: readonly {name: string; type?: string; contents?: string; headerSize?: number}[]
): Map<string, Uint8Array> {
  const blocks = entries.flatMap(entry => {
    const data = strToU8(entry.contents ?? '');
    const header = new Uint8Array(512);
    header.set(strToU8(entry.name));
    header.set(strToU8((entry.headerSize ?? data.length).toString(8).padStart(11, '0') + '\0'), 124);
    header[156] = (entry.type ?? '0').charCodeAt(0);
    const body = new Uint8Array(Math.ceil(data.length / 512) * 512);
    body.set(data);
    return [header, body];
  });
  const tar = new Uint8Array(blocks.reduce((total, block) => total + block.length, 1024));
  blocks.reduce((offset, block) => {
    tar.set(block, offset);
    return offset + block.length;
  }, 0);
  return extractArchive(zipSync({'source.tar': tar}));
}
