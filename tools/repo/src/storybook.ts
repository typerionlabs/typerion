/*
 * `bun run storybook`: builds `ui`'s styles, then runs each workspace's Storybook and a composed one
 * that shows them all in one sidebar, on this machine's loopback alone. With `--tailscale`, as
 * `bun run storybook:tailscale` passes it, every Storybook is also served on the tailnet, and the
 * composed one's refs point there.
 */

import {$} from 'bun';

import {REPO_ROOT, superviseDevTasks} from '#/devTasks.ts';
import {
  computeComposedUrl,
  computeLeafIndexUrls,
  computeRefsEnv,
  LEAF_STORYBOOKS,
  STORYBOOK_SERVERS
} from '#/storybookServers.ts';
import {announceWhenAnswering, startTailnet, waitUntilAnswering} from '#/tailnet/startTailnet.ts';
import {parseTailnetArgs} from '#/tailnet/tailnetArgs.ts';
import {computeServerEnv} from '#/tailnet/tailnetServing.ts';

/*
 * Constants.
 */

/** Storybook opens no browser tab while this names none. */
const NO_BROWSER = {BROWSER: 'none'};

/*
 * Script.
 */

const tailnetChoice = parseTailnetArgs(process.argv.slice(2));

// The editor's styles build on `ui`'s, so `ui`'s design system comes first.
await $`vp run --filter @typerionlabs/ui codegen`.cwd(REPO_ROOT);

const tailnet = await startTailnet(STORYBOOK_SERVERS, tailnetChoice);
const serverEnv = computeServerEnv(process.env, tailnet);

const supervisor = superviseDevTasks();
const leafFilters = LEAF_STORYBOOKS.flatMap(leaf => ['--filter', leaf.workspace]);
// `--no-cache`, since a cached task sees only the environment its inputs declare, and each Storybook
// reads its tailnet name and refs from its own.
supervisor.start(['vp', 'run', '--no-cache', ...leafFilters, '--parallel', 'storybook'], {
  ...serverEnv,
  ...NO_BROWSER
});

// The composed Storybook probes each ref once as it starts, and only a ref that answered then is
// fetched without credentials, which the workspaces' open CORS needs. So it starts once they answer.
if ((await waitUntilAnswering(computeLeafIndexUrls(), supervisor.anyExited())) === 'answering') {
  const composed = supervisor.start(
    ['vp', 'run', '--no-cache', '--filter', '@typerionlabs/storybook', 'storybook'],
    {
      ...serverEnv,
      ...computeRefsEnv(tailnet?.url)
    }
  );
  void announceComposed(composed.exited);
}

const exitCode = await supervisor.waitForFirstExit();
await tailnet?.stop();
process.exit(exitCode);

/*
 * Helpers.
 */

/**
 * Prints where the composed Storybook is once it answers, beside its tailnet address when served.
 * @sideEffect Polls the composed Storybook, and prints.
 */
async function announceComposed(exited: Promise<number>): Promise<void> {
  if (tailnet !== undefined) {
    await announceWhenAnswering(tailnet, exited);
    return;
  }
  if ((await waitUntilAnswering([computeComposedUrl()], exited)) === 'answering') {
    console.log(`\nStorybook, with every workspace's stories: ${computeComposedUrl()}\n`);
  }
}
