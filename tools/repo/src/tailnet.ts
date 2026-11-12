/*
 * Serving a host's dev servers on this machine's tailnet, as the repo's own dev commands do. It reads no
 * environment beyond what its caller passes.
 */

export {announceWhenAnswering, startTailnet} from '#/tailnet/startTailnet.ts';
export {parseTailnetArgs} from '#/tailnet/tailnetArgs.ts';
export type {TailnetChoice} from '#/tailnet/tailnetArgs.ts';
export {computeServerEnv, serveTailnet} from '#/tailnet/tailnetServing.ts';
export type {ServedTailnet, ServingDeps} from '#/tailnet/tailnetServing.ts';
export type {TailnetServer} from '#/tailnet/tailnetSummary.ts';
