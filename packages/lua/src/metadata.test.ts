import {expect, it} from 'vitest';

import {parseMetadata} from '#/metadata.ts';

it('evaluates static rockspec locals, concatenation and conditional property assignments', () => {
  const result = parseMetadata(`
    local package_version = '1.9.0'
    local revision = '1'
    version = package_version .. '-' .. revision
    source = { url = 'example' }
    if package_version == 'scm' then source.branch = 'master' else source.tag = 'v' .. package_version end
  `);
  expect(result.version).toBe('1.9.0-1');
  expect(result.source).toEqual({url: 'example', tag: 'v1.9.0'});
});

it('evaluates only static string formatting and short-circuit conditions', () => {
  const result = parseMetadata(`
    local name = 'say'
    local release = '3'
    version = ('1.4.1-%s'):format(release)
    source = { url = ('https://example/%s'):format(name), tag = release ~= 'scm' and 'v' .. release or nil }
  `);
  expect(result.version).toBe('1.4.1-3');
  expect(result.source).toEqual({url: 'https://example/say', tag: 'v3'});
});

it('keeps branch locals scoped while assignments reach outer locals', () => {
  const result = parseMetadata(`
    local name = 'actual'
    local path = 'before.lua'
    if true then
      local name = 'other'
      path = 'example.lua'
      if true then local path = 'shadow.lua' end
    end
    build = { modules = { [name] = path } }
  `);
  expect(result.build).toEqual({modules: {actual: 'example.lua'}});
});

it('rejects executable metadata calls', () => {
  expect(() => parseMetadata("package = os.execute('bad')")).toThrow(
    'Unsupported executable LuaRocks metadata expression'
  );
});
