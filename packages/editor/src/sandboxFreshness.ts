import {readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';

const PAGE_FILES = ['runtime.html', 'view.html', 'display.html'] as const;

const INPUTS = [
  'package.json',
  'bun.lock',
  'tsconfig.json',
  'tsconfig.base.json',
  'packages/runtime/package.json',
  'packages/runtime/tsconfig.json',
  'packages/runtime/vite.config.ts',
  'packages/runtime/src',
  'packages/format/package.json',
  'packages/format/src',
  'packages/python/package.json',
  'packages/python/src',
  'packages/ui/package.json',
  'packages/ui/src',
  'packages/ui/fonts',
  'tools/config/package.json',
  'tools/config/src',
  'tools/config/tsconfig.base.json'
] as const;

/** @sideEffect Reads build outputs and inputs from disk. */
export function checkSandboxNeedsBuild(root: string, sandboxDir: string): boolean {
  let oldestPage = Number.POSITIVE_INFINITY;
  for (const page of PAGE_FILES) {
    const timestamp = readOutputTime(join(sandboxDir, page));
    if (timestamp === undefined) {
      return true;
    }
    oldestPage = Math.min(oldestPage, timestamp);
  }
  return INPUTS.some(input => checkInputNewer(join(root, input), oldestPage));
}

/** @sideEffect Reads a build output's metadata. */
function readOutputTime(path: string): number | undefined {
  try {
    const stat = statSync(path);
    return stat.isFile() ? stat.mtimeMs : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

/**
 * Directory timestamps also retain source additions and removals.
 * @sideEffect Reads input metadata and directory entries.
 */
function checkInputNewer(path: string, timestamp: number): boolean {
  const stat = statSync(path);
  if (stat.mtimeMs > timestamp) {
    return true;
  }
  if (!stat.isDirectory()) {
    return false;
  }
  return readdirSync(path).some(name => checkInputNewer(join(path, name), timestamp));
}
