/*
 * `bun run dev` builds styles and runtime sandbox pages, then runs workspace dev tasks on loopback.
 * Tailnet mode fails before preparation because the device's single hostname cannot isolate cookies.
 */

import {$} from 'bun';

import {checkDevServing, DEV_PREPARATION} from '#/devServers.ts';
import {REPO_ROOT, superviseDevTasks} from '#/devTasks.ts';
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

checkDevServing(parseTailnetArgs(process.argv.slice(2)));

for (const command of DEV_PREPARATION) {
  await $`${command}`.cwd(REPO_ROOT);
}

const supervisor = superviseDevTasks();
supervisor.start(
  ['vp', 'run', '--no-cache', '--filter', `!${ROOT_PACKAGE}`, '--parallel', 'dev'],
  computeServerEnv(process.env, undefined)
);

const exitCode = await supervisor.waitForFirstExit();
process.exit(exitCode);
