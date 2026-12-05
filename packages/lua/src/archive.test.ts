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
