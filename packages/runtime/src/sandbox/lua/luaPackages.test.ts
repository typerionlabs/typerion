import {expect, test} from 'vite-plus/test';
import {LuaFactory} from 'wasmoon';
import wasmUrl from 'wasmoon/dist/glue.wasm?url';

import RUN_CELL from '#/sandbox/lua/runCell.lua?raw';
import {decode, encode, runEncoded, setAscii} from '#/sandbox/lua/value-codec.js';
import VALUE_CODEC from '#/sandbox/lua/value-codec.lua?raw';

test('retained Lua closures keep their pinned package environment without admitting a removed provider', async () => {
  const factory = new LuaFactory(wasmUrl);
  const lua = await factory.createEngine({enableProxy: false});
  try {
    await factory.mountFile('/typerion-codec.lua', VALUE_CODEC);
    runEncoded(lua, `${RUN_CELL}\nreturn 'n'`);
    setAscii(
      lua,
      '_wire',
      encode({
        cellName: 'before',
        modulePath: 'cell.before',
        inputs: {},
        packageKey: 'old',
        packageSources: {example: 'return {version="old"}'},
        source: 'return {read=function() return require("example").version end}'
      })
    );
    runEncoded(lua, 'return __typerion_run(_wire)');
    runEncoded(lua, 'return __typerion_commit()');
    setAscii(
      lua,
      '_wire',
      encode({
        cellName: 'after',
        modulePath: 'cell.after',
        inputs: {'cell.before': {language: 'lua', modulePath: 'cell.before'}},
        packageKey: 'new',
        packageSources: {example: 'return {version="new"}'},
        source: `local current = require("example")
local before = require("cell.before")
return {old=before.read(), current=current.version, same=require("example") == current,
  cached=package.loaded.example == current}`
      })
    );
    expect(decode(runEncoded(lua, 'return __typerion_run(_wire)'))).toMatchObject({
      values: {old: 'old', current: 'new', same: true, cached: true}
    });
    runEncoded(lua, 'return __typerion_commit()');
    setAscii(
      lua,
      '_wire',
      encode({
        cellName: 'without',
        modulePath: 'cell.without',
        inputs: {},
        packageKey: 'empty',
        packageSources: {},
        source: 'return {value=require("example")}'
      })
    );
    expect(() => runEncoded(lua, 'return __typerion_run(_wire)')).toThrow(
      /example.*no pinned LuaRocks package/
    );
  } finally {
    lua.global.close();
  }
});

test('live scalar-exporting cells retain their package module cache through garbage collection', async () => {
  const factory = new LuaFactory(wasmUrl);
  const lua = await factory.createEngine({enableProxy: false});
  try {
    await factory.mountFile('/typerion-codec.lua', VALUE_CODEC);
    runEncoded(lua, `${RUN_CELL}\nreturn 'n'`);
    const results = [];
    for (const cellName of ['first', 'second']) {
      setAscii(
        lua,
        '_wire',
        encode({
          cellName,
          modulePath: `cell.${cellName}`,
          inputs: {},
          packageKey: 'same-owner-and-pins',
          packageSources: {counter: 'return {count=0}'},
          source:
            'local counter=require("counter");counter.count=counter.count+1;return {count=counter.count}'
        })
      );
      results.push(decode(runEncoded(lua, 'return __typerion_run(_wire)')));
      runEncoded(lua, 'return __typerion_commit()');
      runEncoded(lua, 'collectgarbage("collect");return "n"');
    }
    expect(results).toMatchObject([{values: {count: 1}}, {values: {count: 2}}]);
  } finally {
    lua.global.close();
  }
});

test('keeps author cell and pinned package frames in Lua failures', async () => {
  const factory = new LuaFactory(wasmUrl);
  const lua = await factory.createEngine({enableProxy: false});
  try {
    await factory.mountFile('/typerion-codec.lua', VALUE_CODEC);
    runEncoded(lua, `${RUN_CELL}\nreturn 'n'`);
    setAscii(
      lua,
      '_wire',
      encode({
        cellName: 'probe',
        modulePath: 'cell.probe',
        inputs: {},
        packageKey: 'pinned',
        packageSources: {example: 'return {fail=function()\n  error("package failure")\nend}'},
        source: 'local example = require("example")\nexample.fail()\nreturn {}'
      })
    );
    const failure = (() => {
      try {
        runEncoded(lua, 'return __typerion_run(_wire)');
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error('Expected the package to fail.');
    })();
    expect(failure.split('\n')[0]).toBe('rock.example.lua:2: package failure');
    expect(failure).toMatch(/\trock\.example\.lua:2: in field 'fail'/);
    expect(failure).toMatch(/\tcell\.probe\.lua:2: in local 'chunk'/);
    for (const frame of failure.split('\n').slice(1)) {
      expect(frame).toMatch(/^(?:stack traceback:|\s+(?:cell|rock)\..*\.lua:\d+:)/);
    }
  } finally {
    lua.global.close();
  }
});
