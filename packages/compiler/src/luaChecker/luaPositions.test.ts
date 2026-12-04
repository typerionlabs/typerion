import {describe, expect, it} from 'vite-plus/test';

import {createLuaPositionMap} from '#/luaChecker/luaPositions.ts';

describe('Lua source positions', () => {
  it('maps UTF-8 and UTF-16 boundaries without changing CRLF or combining marks', () => {
    const source = 'a🌙e\u0301\r\nz';
    const positions = createLuaPositionMap(source);
    expect(positions.offsetToByte(3)).toBe(5);
    expect(positions.byteToOffset(5)).toBe(3);
    expect(positions.offsetToByte(5)).toBe(8);
    expect(positions.byteToOffset(8)).toBe(5);
    expect(positions.offsetToByte(source.length)).toBe(11);
    expect(positions.byteToOffset(11)).toBe(source.length);
  });

  it('rejects interior, invalid and stale offsets', () => {
    const positions = createLuaPositionMap('🌙');
    expect(positions.offsetToByte(1)).toBeUndefined();
    expect(positions.byteToOffset(1)).toBeUndefined();
    expect(positions.byteToOffset(3)).toBeUndefined();
    expect(positions.byteToOffset(5)).toBeUndefined();
    expect(positions.offsetToByte(-1)).toBeUndefined();
  });
});
