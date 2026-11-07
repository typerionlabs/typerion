import {COMPOSED_STORYBOOK_PORT} from '@typerionlabs/storybook/composed';

import type {TailnetServer} from '#/tailnet/tailnetSummary.ts';

/*
 * Constants.
 */

/**
 * Each workspace's own Storybook, which the composed one shows as a ref, at the port its own
 * `storybook` script sets.
 */
export const LEAF_STORYBOOKS = [
  {id: 'ui', title: 'UI', workspace: '@typerionlabs/ui', port: 6006},
  {id: 'editor', title: 'Editor', workspace: '@typerionlabs/editor', port: 6007}
] as const;

/** Names the composed Storybook's refs, as `tools/storybook` reads them. */
const REFS_SETTING = 'TYPERION_STORYBOOK_REFS';

const LOOPBACK_ORIGIN = 'http://127.0.0.1';

/** The Storybooks `bun run storybook` serves on the tailnet as well as this machine, composed first. */
export const STORYBOOK_SERVERS: readonly TailnetServer[] = [
  {port: COMPOSED_STORYBOOK_PORT, shown: {label: 'Storybook', path: '/'}},
  ...LEAF_STORYBOOKS.map(leaf => ({port: leaf.port, shown: {label: leaf.title, path: '/'}}))
];

/*
 * Helpers.
 */

/**
 * The composed Storybook's refs, as its environment names them. The browser fetches each ref itself,
 * so with the tailnet served every ref is its tailnet URL, which this machine reaches too.
 */
export function computeRefsEnv(tailnetUrl: string | undefined): Readonly<Record<string, string>> {
  const base = tailnetUrl ?? LOOPBACK_ORIGIN;
  const refs = Object.fromEntries(
    LEAF_STORYBOOKS.map(leaf => [leaf.id, {title: leaf.title, url: `${base}:${leaf.port}`}])
  );
  return {[REFS_SETTING]: JSON.stringify(refs)};
}

/** Where each workspace's Storybook answers once its index is built, which the composed one probes. */
export function computeLeafIndexUrls(): readonly string[] {
  return LEAF_STORYBOOKS.map(leaf => `${LOOPBACK_ORIGIN}:${leaf.port}/index.json`);
}

/** The composed Storybook's address on this machine. */
export function computeComposedUrl(): string {
  return `${LOOPBACK_ORIGIN}:${COMPOSED_STORYBOOK_PORT}/`;
}
