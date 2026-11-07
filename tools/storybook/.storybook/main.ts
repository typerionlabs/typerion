import type {StorybookConfig} from '@storybook/react-vite';
import {computeAllowedHosts, readTailnet} from '@typerionlabs/config/tailnet';

// Node refuses a `#/` import as Storybook loads this config, so it reaches `src` by path.
import {readStorybookRefs} from '../src/refs.ts';

/*
 * Constants.
 */

/** The tailnet's name when the repo's Storybook launcher also serves it, on a proxy. */
const allowedHosts = computeAllowedHosts(readTailnet(process.env));

/*
 * Config.
 */

/**
 * One sidebar over each workspace's own Storybook, which builds its own styles. It holds no stories of
 * its own, only refs, which the launcher names, since the browser fetches each ref's index itself.
 */
const config: StorybookConfig = {
  // Storybook refuses an empty list, so this names stories that never exist here.
  stories: ['./*.stories.tsx'],
  addons: ['@storybook/addon-a11y', '@storybook/addon-themes'],
  framework: '@storybook/react-vite',
  // Storybook passes these to its Vite too.
  core: {disableTelemetry: true, allowedHosts},
  refs: readStorybookRefs(process.env)
};

export default config;
