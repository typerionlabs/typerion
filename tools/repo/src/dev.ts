/*
 * `bun run dev` builds styles and runtime sandbox pages, then runs workspace dev tasks on loopback.
 * Tailnet mode also serves the cookie-free local app and its sandbox through HTTPS proxies.
 */

import {$} from 'bun';

import {computeLocalServerEnv, DEV_PREPARATION, DEV_SERVERS} from '#/devServers.ts';
import {REPO_ROOT, superviseDevTasks} from '#/devTasks.ts';
import {announceWhenAnswering, startTailnet} from '#/tailnet/startTailnet.ts';
import {parseTailnetArgs} from '#/tailnet/tailnetArgs.ts';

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

for (const command of DEV_PREPARATION) {
  await $`${command}`.cwd(REPO_ROOT);
}

const tailnet = await startTailnet(DEV_SERVERS, tailnetChoice);

const supervisor = superviseDevTasks();
const devTasks = supervisor.start(
  ['vp', 'run', '--no-cache', '--filter', `!${ROOT_PACKAGE}`, '--parallel', 'dev'],
  computeLocalServerEnv(process.env, tailnet)
);

if (tailnet !== undefined) {
  void announceWhenAnswering(tailnet, devTasks.exited);
}

const exitCode = await supervisor.waitForFirstExit();
await tailnet?.stop();
process.exit(exitCode);
