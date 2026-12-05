import {readNotebookFile} from '@typerionlabs/format';
import {expect, test} from 'vite-plus/test';

import {readLuaAdmissionProblems} from '#/luaChecker/luaPackages.ts';
import type {LuaPackageCheck} from '#/luaChecker/luaPackages.ts';

test('admits only a pinned provider for a literal global require', async () => {
  const source = `---\ntyperion: 1\n---\n\n\`\`\`lua {#main}\nlocal a = require("actual.module")\nlocal b = require("missing")\nlocal c = require("math")\n-- require("comment")\nreturn {}\n\`\`\`\n`;
  const notebook = readNotebookFile(source).notebook;
  if (notebook === undefined) {
    throw new Error('The Lua fixture must read.');
  }
  const lua = {modules: {'actual.module': 'actual/module.lua'}, files: {'actual/module.lua': 'a'.repeat(64)}};
  const check: LuaPackageCheck = {
    failures: [],
    resolution: {
      packages: {},
      resolved: {},
      sources: [],
      environment: [{name: 'different-rock-name', version: '1.0-1', sha256: 'b'.repeat(64), lua}]
    }
  };
  expect(await readLuaAdmissionProblems(notebook, check)).toMatchObject([
    {
      cell: 'main',
      code: 'luarocks-provider',
      message: 'No pinned LuaRocks package provides `missing`. Pin its package before running.'
    }
  ]);
});
