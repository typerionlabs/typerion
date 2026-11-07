/*
 * `bun run dev`: builds `ui`'s and the editor's styles, then runs every workspace's dev task. The
 * servers listen on this machine's loopback alone. With `--tailscale`, as `bun run dev:tailscale` passes
 * it, the local app is also served on the tailnet, over HTTPS at this machine's tailnet name, so a phone
 * on the tailnet opens it as a secure page.
 */

import {$} from 'bun';

import {DEV_SERVERS} from '#/devServers.ts';
import {REPO_ROOT, superviseDevTasks} from '#/devTasks.ts';
import {announceWhenAnswering, startTailnet} from '#/tailnet/startTailnet.ts';
import {parseTailnetArgs} from '#/tailnet/tailnetArgs.ts';
import {computeServerEnv} from '#/tailnet/tailnetServing.ts';

/*
 * Constants.
 */

/**
 * The repo root's own package, left out of the workspaces' dev tasks: its `dev` is this script, which
 * would start itself again.
 */
const ROOT_PACKAGE = 'typerion';

/*
 * Script.
 */

const tailnetChoice = parseTailnetArgs(process.argv.slice(2));

await $`vp run --filter @typerionlabs/ui codegen`.cwd(REPO_ROOT);
await $`vp run --filter @typerionlabs/editor codegen`.cwd(REPO_ROOT);

const tailnet = await startTailnet(DEV_SERVERS, tailnetChoice);

const supervisor = superviseDevTasks();
// `--no-cache`, since a cached task sees only the environment its inputs declare, and the app reads
// its tailnet name from its own. Vite+ leaves `vp dev` uncached already, so this keeps that explicit.
const devTasks = supervisor.start(
  ['vp', 'run', '--no-cache', '--filter', `!${ROOT_PACKAGE}`, '--parallel', 'dev'],
  computeServerEnv(process.env, tailnet)
);

if (tailnet !== undefined) {
  void announceWhenAnswering(tailnet, devTasks.exited);
}

const exitCode = await supervisor.waitForFirstExit();
await tailnet?.stop();
process.exit(exitCode);
