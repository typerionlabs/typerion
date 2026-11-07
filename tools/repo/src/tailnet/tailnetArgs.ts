import {parseArgs} from 'node:util';

/*
 * Types.
 */

/** Whether a dev command serves this machine alone, or this machine's tailnet as well. */
export type TailnetChoice = 'loopback' | 'tailnet';

/*
 * Helpers.
 */

/**
 * The choice `args` make: this machine alone, unless `--tailscale` asks for the tailnet too.
 * @throws On any other argument, so a typo never starts servers the reader didn't ask for.
 */
export function parseTailnetArgs(args: readonly string[]): TailnetChoice {
  const {values} = parseArgs({
    args: [...args],
    options: {tailscale: {type: 'boolean', default: false}},
    strict: true,
    allowPositionals: false
  });
  return values.tailscale ? 'tailnet' : 'loopback';
}
