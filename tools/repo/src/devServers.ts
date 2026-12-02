import {computeServerEnv} from '#/tailnet/tailnetServing.ts';
import type {ServedTailnet} from '#/tailnet/tailnetServing.ts';
import type {TailnetServer} from '#/tailnet/tailnetSummary.ts';

/*
 * Constants.
 */

/** The local app's dev port, as its `vite.config.ts` sets it. */
const APP_PORT = 5380;

const SANDBOX_PORT = APP_PORT + 1;

/** The local app and its sandbox share the tailnet's certificate on separate origins. */
export const DEV_SERVERS: readonly TailnetServer[] = [
  {port: APP_PORT, shown: {label: 'App', path: '/'}},
  {port: SANDBOX_PORT}
];

/**
 * What `bun run dev` builds before its servers start, each a cached task: the styles, and the runtime's
 * sandbox pages. The servers start with `--parallel`, which skips the `dependsOn` edge that would build
 * the pages first.
 */
export const DEV_PREPARATION: readonly (readonly string[])[] = [
  ['vp', 'run', '--filter', '@typerionlabs/ui', 'codegen'],
  ['vp', 'run', '--filter', '@typerionlabs/editor', 'codegen'],
  ['vp', 'run', '--filter', '@typerionlabs/runtime', 'build']
];

/*
 * Helpers.
 */

/** Only the cookie-free local app may share its tailnet host with notebook sandboxes. */
export function computeLocalServerEnv(
  env: Readonly<Record<string, string | undefined>>,
  served: ServedTailnet | undefined
): Record<string, string | undefined> {
  return {
    ...computeServerEnv(env, served),
    VITE_SANDBOX_SEPARATION: served === undefined ? 'host' : 'cookie-free-port'
  };
}
