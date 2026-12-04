import {describe, expect, test} from 'vitest';
import {LuaFactory} from 'wasmoon';
import wasmUrl from 'wasmoon/dist/glue.wasm?url';

import {createLuaCapabilityScopes} from '#/sandbox/lua/luaCapabilityScopes.ts';
import {createLuaPicks} from '#/sandbox/lua/luaPicks.ts';
import {
  decode,
  encode,
  markCapability,
  readCapability,
  runEncoded,
  setAscii
} from '#/sandbox/lua/value-codec.js';
import VALUE_CODEC from '#/sandbox/lua/value-codec.lua?raw';

describe('Lua value codec', () => {
  test('round trips values through Lua without lossy conversion', async () => {
    const factory = new LuaFactory(wasmUrl);
    const lua = await factory.createEngine({enableProxy: false});
    try {
      await factory.mountFile('/value.lua', VALUE_CODEC);
      runEncoded(lua, "package.path='/?.lua;'..package.path; V=require('value'); return 'n'");
      const roundTrip = (value: unknown): unknown => {
        setAscii(lua, '_wire', encode(value));
        return decode(runEncoded(lua, 'return V.encode(V.decode(_wire))'));
      };
      const values = [
        null,
        false,
        true,
        -0,
        NaN,
        Infinity,
        9007199254740993n,
        'a\0🌙',
        new Uint8Array([0, 255, 128]),
        [],
        {},
        [1, null, 3],
        {nested: {missing: null}}
      ];
      for (const value of values) {
        expect(roundTrip(value)).toEqual(value);
      }
      expect(decode(runEncoded(lua, 'return V.encode(V.array(table.pack(1,nil,3,nil)))'))).toEqual([
        1,
        null,
        3,
        null
      ]);
      expect(decode(runEncoded(lua, 'return V.encode({})'))).toEqual({});
      expect(decode(runEncoded(lua, 'return V.encode(V.array())'))).toEqual([]);
      const columns = [{name: 'amount', type: 'number', hasBlank: false}];
      const rows = Object.assign([{amount: 17}, {amount: 4}], {columnTypes: columns});
      setAscii(lua, '_wire', encode(rows));
      const table = decode(
        runEncoded(
          lua,
          `
        local rows=V.decode(_wire)
        local total=0
        for _, row in ipairs(rows) do total=total+row.amount end
        return V.encode({total=total,rows=rows})
      `
        )
      );
      expect(table).toMatchObject({total: 21, rows: {columnTypes: columns}});
      const emptyRows = Object.assign([], {columnTypes: columns});
      expect(roundTrip(emptyRows)).toMatchObject({columnTypes: columns});
      const ordinary = {__typerion_pick: 'ordinary', __typerion_file: 'ordinary'};
      const plain = roundTrip(ordinary) as object;
      expect(plain).toEqual(ordinary);
      expect(readCapability(plain)).toBeUndefined();
      const capability = roundTrip(markCapability({__typerion_pick: 'known'}, 'pick')) as object;
      expect(readCapability(capability)).toBe('pick');
      setAscii(lua, '_wire', encode(markCapability({__typerion_pick: 'retained'}, 'pick')));
      expect(decode(runEncoded(lua, 'return V.encode(V.decode(_wire)==V.decode(_wire))'))).toBe(true);
      runEncoded(
        lua,
        "retained=(function(item) return function() return item end end)(V.decode(_wire)); return 'n'"
      );
      expect(decode(runEncoded(lua, 'return V.encode(V.liveCapabilities())'))).toContain('pretained');
      runEncoded(lua, "retained=nil; return 'n'");
      expect(decode(runEncoded(lua, 'return V.encode(V.liveCapabilities())'))).not.toContain('pretained');
      const project = createLuaPicks(createLuaCapabilityScopes(async () => new Set()).own).toLua;
      expect(() =>
        roundTrip(
          project({
            nested: new Map<number | string, string>([
              [1, 'a'],
              ['1', 'b']
            ])
          })
        )
      ).toThrow(/nested.*Map keys collide.*unique text keys/);
      const decorated = Object.assign([1], {extra: 'kept'});
      expect(() => roundTrip(project({nested: decorated}))).toThrow(
        /nested.*non-index property extra.*record/
      );
      expect(
        roundTrip(
          project(
            new Map<number | string, string>([
              [1, 'a'],
              ['2', 'b']
            ])
          )
        )
      ).toEqual({'1': 'a', '2': 'b'});
      expect(() => encode({id: 9223372036854775808n})).toThrow(/id.*signed 64-bit.*decimal text/);
      expect(() => runEncoded(lua, 'return V.encode({nested={text=string.char(255)}})')).toThrow(
        /nested.*text.*invalid UTF-8.*value.bytes/s
      );
    } finally {
      lua.global.close();
    }
  });
});
