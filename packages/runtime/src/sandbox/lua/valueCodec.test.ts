import {isCalendarDate, markCalendarDate} from '@typerionlabs/format/temporal';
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

/*
 * Constants.
 */

/** A buffer far past a picture's, since no limit applies to one value's bytes. */
const LARGE_BYTES = 16 * 1024 * 1024;

/*
 * Tests.
 */

describe('Lua value codec', () => {
  test('round trips values through Lua without lossy conversion', async () => {
    const factory = new LuaFactory(wasmUrl);
    const lua = await factory.createEngine({enableProxy: false});
    try {
      await factory.mountFile('/typerion-codec.lua', VALUE_CODEC);
      runEncoded(lua, "V=assert(loadfile('/typerion-codec.lua'))(); return 'n'");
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
        [1, null, 3]
      ];
      for (const value of values) {
        expect(roundTrip(value)).toEqual(value);
      }
      expect(decode(runEncoded(lua, "return V.encode(V.decode('n') == nil)"))).toBe(true);
      expect(() => runEncoded(lua, 'return V.encode({missing=V.null})')).toThrow(
        /missing.*only valid in array slots.*nil/
      );
      expect(() => runEncoded(lua, 'return V.encode(V.null)')).toThrow(/only valid in array slots/);
      expect(decode(runEncoded(lua, 'return V.encode(V.rows({}, {}))'))).toEqual(
        Object.assign([], {columnTypes: []})
      );
      expect(roundTrip({nested: {missing: null}})).toEqual({nested: {}});
      setAscii(lua, '_wire', encode({row: {y: null}, slots: [1, null, 3]}));
      expect(
        decode(
          runEncoded(
            lua,
            `
        local value = V.decode(_wire)
        return V.encode({absent=value.row.y == nil, falsy=not value.row.y,
          length=#value.slots, text=tostring(value.slots[2]), truthy=not not value.slots[2]})
      `
          )
        )
      ).toEqual({absent: true, falsy: true, length: 3, text: 'null', truthy: true});
      const nullableRows = Object.assign([{y: null}, {y: 'kept'}], {
        columnTypes: [{name: 'y', type: 'text', hasBlank: true}]
      });
      setAscii(lua, '_wire', encode(nullableRows));
      const nullable = decode(
        runEncoded(
          lua,
          `
        local rows = V.decode(_wire)
        assert(rows[1].y == nil and not rows[1].y)
        return V.encode(rows)
      `
        )
      );
      expect(nullable).toEqual(nullableRows);
      const day = markCalendarDate(new Date('2026-11-03T00:00:00.000Z'));
      const moment = new Date('2026-11-03T00:00:00.000Z');
      const temporal = roundTrip({day, moment, clock: {__typerionTime: '00:15:12.123456'}}) as {
        day: Date;
        moment: Date;
        clock: {__typerionTime: string};
      };
      expect(isCalendarDate(temporal.day)).toBe(true);
      expect(isCalendarDate(temporal.moment)).toBe(false);
      expect(temporal.clock.__typerionTime).toBe('00:15:12.123456');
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
      expect(decode(runEncoded(lua, 'return V.encode({nested={text=string.char(0,255,128)}})'))).toEqual({
        nested: {text: new Uint8Array([0, 255, 128])}
      });
    } finally {
      lua.global.close();
    }
  });

  test("carries a run result's strings as their own bytes, from every byte value to 16 MiB", async () => {
    const factory = new LuaFactory(wasmUrl);
    const lua = await factory.createEngine({enableProxy: false});
    try {
      await factory.mountFile('/typerion-codec.lua', VALUE_CODEC);
      const wire = runEncoded(
        lua,
        `
        local V = assert(loadfile('/typerion-codec.lua'))()
        local all = {}
        for byte = 0, 255 do all[#all + 1] = string.char(byte) end
        local every = table.concat(all)
        return V.encodeExports({
          every = V.bytes(every), zeros = V.bytes('\0a\0'), empty = V.bytes(''), text = 'été\0',
          invalid = string.char(255, 0), large = V.bytes(string.rep(every, ${LARGE_BYTES / 256}))
        })
      `
      );
      const {values} = decode(wire) as {values: Record<string, Uint8Array | string>};
      const large = values.large as Uint8Array;

      expect(wire.length).toBeLessThan(LARGE_BYTES + 2_000);
      expect(values.every).toEqual(Uint8Array.from({length: 256}, (_, byte) => byte));
      expect(values.zeros).toEqual(new Uint8Array([0, 97, 0]));
      expect(values.empty).toEqual(new Uint8Array(0));
      expect(values.text).toBe('été\0');
      expect(values.invalid).toEqual(new Uint8Array([255, 0]));
      expect(large).toHaveLength(LARGE_BYTES);
      expect(large.buffer.byteLength).toBe(LARGE_BYTES);
      expect(large[LARGE_BYTES - 1]).toBe(255);
      expect(large[1_000_005]).toBe(1_000_005 % 256);
    } finally {
      lua.global.close();
    }
  });
});
