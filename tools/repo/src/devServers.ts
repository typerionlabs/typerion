import type {TailnetServer} from '#/tailnet/tailnetSummary.ts';

/*
 * Constants.
 */

/** The local app's dev port, as its `vite.config.ts` sets it. */
const APP_PORT = 5380;

/** A notebook's sandbox is the app's next port, a different origin, which walls its code off from the app. */
const SANDBOX_PORT = APP_PORT + 1;

/** The servers `bun run dev` serves on the tailnet as well as this machine. */
export const DEV_SERVERS: readonly TailnetServer[] = [
  {port: APP_PORT, shown: {label: 'App', path: '/'}},
  {port: SANDBOX_PORT}
];
