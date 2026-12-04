import * as v from 'valibot';

import {projectLuaValue} from '#/sandbox/lua/luaValueGraph.ts';
import {markCapability, readCapability} from '#/sandbox/lua/value-codec.js';
import {createReaderFileKey, readReaderFileKey} from '#/sandbox/readerFiles.ts';
import type {NativeFileStart, ReaderFileResolver, ReaderFileValue} from '#/sandbox/readerFiles.ts';
import {nativeFileControlsSchema} from '#/schemas/controls.ts';
import type {NativeFileControl} from '#/schemas/controls.ts';

const FILE_KEY = '__typerion_file';

type FileIdentity = {readonly modulePath: string; readonly generation: number; readonly key: string};

function accepts(file: File, patterns: readonly string[]): boolean {
  if (patterns.length === 0) {
    return true;
  }
  return patterns.some(pattern => {
    const text = pattern.toLowerCase();
    if (text.startsWith('.')) {
      return file.name.toLowerCase().endsWith(text);
    }
    if (text.endsWith('/*')) {
      return file.type.toLowerCase().startsWith(text.slice(0, -1));
    }
    return file.type.toLowerCase() === text;
  });
}

function readFileOptions(options: Record<string, unknown>) {
  const accept = options.accept ?? [];
  const multiple = options.multiple ?? false;
  const label = options.label;
  if (
    !Array.isArray(accept) ||
    !accept.every(item => typeof item === 'string' && (item.startsWith('.') || item.includes('/')))
  ) {
    throw new TypeError("file's accept must be extensions or MIME types, such as ['.csv', 'image/*'].");
  }
  if (typeof multiple !== 'boolean') {
    throw new TypeError("file's multiple must be true or false.");
  }
  if (label !== undefined && typeof label !== 'string') {
    throw new TypeError("file's label must be short text.");
  }
  return {accept, multiple, label};
}

function findPreviousFile(
  starts: readonly NativeFileStart[],
  calls: readonly NativeFileControl[],
  id: number,
  label: string | undefined
) {
  const matches = starts.filter(start =>
    label === undefined ? start.label === undefined && start.id === id : start.label === label
  );
  const index = label === undefined ? 0 : calls.filter(call => call.label === label).length;
  const candidate = matches[index];
  return candidate !== undefined && !calls.some(call => call.key === candidate.value.key)
    ? candidate
    : undefined;
}

function makeFileControl(
  id: number,
  options: {accept: string[]; multiple: boolean; label: string | undefined},
  choice: NativeFileStart | undefined,
  selected: readonly ReaderFileValue[]
): NativeFileControl {
  return v.parse(nativeFileControlsSchema, [
    {
      kind: 'file',
      id,
      label: options.label,
      accept: options.accept,
      count: options.multiple ? 'several' : 'one',
      key: choice?.value.key ?? createReaderFileKey(),
      revision: choice?.value.revision ?? 0,
      value: selected.map(({file}) => ({name: file.name, size: file.size, type: file.type}))
    }
  ])[0]!;
}

export function createLuaFiles(read: ReaderFileResolver, own: (release: () => void, token: string) => void) {
  const known = new Map<string, FileIdentity>();
  const fileValue = (owner: FileIdentity): Record<string, unknown> => {
    const staged = read(owner.modulePath, owner.generation, owner.key);
    const id = createReaderFileKey();
    known.set(id, owner);
    own(() => {
      known.delete(id);
    }, `q${id}`);
    return markCapability(
      {
        [FILE_KEY]: id,
        path: staged.path,
        name: staged.file.name,
        size: staged.file.size,
        type: staged.file.type
      },
      'file'
    );
  };
  const transform = (
    root: unknown,
    modulePath: string,
    generation: number,
    direction: 'toLua' | 'fromLua'
  ): unknown =>
    projectLuaValue(root, part => {
      if (direction === 'toLua' && part instanceof File) {
        return {value: fileValue({modulePath, generation, key: readReaderFileKey(part)})};
      }
      if (
        direction === 'fromLua' &&
        readCapability(part) === 'file' &&
        FILE_KEY in part &&
        typeof part[FILE_KEY] === 'string'
      ) {
        const owner = known.get(part[FILE_KEY]);
        if (owner !== undefined) {
          return {value: read(owner.modulePath, owner.generation, owner.key).file};
        }
        throw new Error('This file is no longer loaded. Run the cell that imports it again.');
      }
      return undefined;
    });
  return {
    toLua: (value: unknown, modulePath: string, generation: number): unknown =>
      transform(value, modulePath, generation, 'toLua'),
    fromLua: (value: unknown): unknown => transform(value, '', 0, 'fromLua'),
    createControl: (
      modulePath: string,
      generation: number,
      starts: readonly NativeFileStart[],
      calls: readonly NativeFileControl[],
      id: number,
      _nth: number,
      options: Record<string, unknown>
    ): {readonly call: NativeFileControl; readonly selected: unknown} => {
      const fileOptions = readFileOptions(options);
      const {accept, multiple, label} = fileOptions;
      const previous = findPreviousFile(starts, calls, id, label);
      const chosen = (previous?.value.fileKeys ?? []).map(key => read(modulePath, generation, key));
      const fits = (multiple || chosen.length <= 1) && chosen.every(item => accepts(item.file, accept));
      const selected = fits ? chosen : [];
      const choice = fits ? previous : undefined;
      const call = makeFileControl(id, fileOptions, choice, selected);
      const values = selected.map(item => fileValue({modulePath, generation, key: item.key}));
      return {call, selected: multiple ? values : (values[0] ?? null)};
    }
  };
}
