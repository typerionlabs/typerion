import {readFile} from 'node:fs/promises';

import {createTestAssetCache} from '@typerionlabs/config/testAssets';
import {readNotebookFile} from '@typerionlabs/format';
import {createLuaPackageResolver} from '@typerionlabs/lua';
import {expect, test} from 'vite-plus/test';

import {analyzeLua, loadLuaAnalyzer, luaSharedTypes} from '#/luaChecker/luaChecker.ts';

test('checks a callable-table package without a false non-callable warning', async () => {
  const cache = createTestAssetCache();
  const resolver = createLuaPackageResolver(async input => {
    const url = input instanceof Request ? input.url : String(input);
    const {body, status, headers} = await cache.read(url);
    return new Response(new Uint8Array(body), {status, headers});
  });
  const {sources} = await resolver.prepare({
    packages: {luarocks: {inspect: {version: '3.1.1-0', sha256: undefined}}},
    resolved: {}
  });
  const notebook = readNotebookFile(`---
typerion: 1
---
\`\`\`lua {#main}
local inspect = require("inspect")
return {text=inspect({answer=42})}
\`\`\`
`).notebook!;
  const analyzer = await loadLuaAnalyzer(
    await readFile(new URL('../vendor/emmylua/checker_bg.wasm', import.meta.url))
  );
  const result = analyzeLua(analyzer, notebook, [], sources);
  expect(result.cells.flatMap(cell => cell.diagnostics)).toEqual([]);
});

test('checks inferred __call arguments without treating every table as callable', async () => {
  const notebook = readNotebookFile(`---
typerion: 1
---
\`\`\`lua {#main}
local callable = {}
setmetatable(callable, {
---@param value number
---@return number
__call=function(_self, value)
  return value + 1
end})
local plain = {}
return {answer=callable(41), invalid=plain()}
\`\`\`
`).notebook!;
  const analyzer = await loadLuaAnalyzer(
    await readFile(new URL('../vendor/emmylua/checker_bg.wasm', import.meta.url))
  );
  const result = analyzeLua(analyzer, notebook);
  expect(result.cells.flatMap(cell => cell.diagnostics).map(diagnostic => diagnostic.code)).toEqual([
    'call-non-callable'
  ]);
  expect(luaSharedTypes(result).get('main')?.get('answer')).toBe('number');
});
