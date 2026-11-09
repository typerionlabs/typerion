import {parseArgs} from 'node:util';

/*
 * Types.
 */

/** Whether the build writes the vendored files, or only compares a fresh build with them. */
export type TsrsBuildMode = 'vendor' | 'check';

/*
 * Helpers.
 */

/**
 * The mode `args` ask for: vendor the build, unless `--check` asks to compare.
 * @throws On any other argument, so a typo never rewrites the vendored files.
 */
export function parseTsrsArgs(args: readonly string[]): TsrsBuildMode {
  const {values} = parseArgs({
    args: [...args],
    options: {check: {type: 'boolean', default: false}},
    strict: true,
    allowPositionals: false
  });
  return values.check ? 'check' : 'vendor';
}
