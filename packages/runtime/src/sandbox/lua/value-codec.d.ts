import type {LuaEngine, LuaThread} from 'wasmoon';

export function markCapability<T extends object>(value: T, kind: 'pick' | 'file'): T;
export function readCapability(value: object): 'pick' | 'file' | undefined;
export function encode(value: unknown): string;
export function decode(wire: string): unknown;
export function readAscii(thread: LuaThread, index: number): string;
export function setAscii(lua: LuaEngine, name: string, value: string): void;
export function runEncoded(lua: LuaEngine, source: string, name?: string): string;
