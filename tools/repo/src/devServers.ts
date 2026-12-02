import type {TailnetChoice} from '#/tailnet/tailnetArgs.ts';

/*
 * Constants.
 */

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

/** @throws When the requested tailnet mode cannot isolate notebook code from the app's cookies. */
export function checkDevServing(choice: TailnetChoice): void {
  if (choice === 'tailnet') {
    throw new Error(
      'dev:tailscale needs a separate HTTPS hostname for the sandbox. Another port on the app’s host still shares cookies. This command cannot provision that hostname. Use `bun run dev` locally. Tailnet serving requires a separately provisioned sandbox host, such as a Tailscale Service (Tailscale 1.86+, a tagged host, and admin approval).'
    );
  }
}
