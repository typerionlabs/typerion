import type {StorybookConfig} from '@storybook/react-vite';
import {
  computeAllowedHosts,
  computeStorybookCors,
  computeStorybookSecurity,
  readTailnet
} from '@typerionlabs/config/tailnet';
// By the package's own name: Node refuses a `#/` import as Storybook loads a workspace's config.
import {COMPOSED_STORYBOOK_PORT} from '@typerionlabs/storybook/composed';

/*
 * Helpers.
 */

/**
 * A workspace's own Storybook config, with the addons every workspace uses. On the tailnet, as the
 * repo's Storybook launcher serves it, it answers under the tailnet's name, and lets the composed
 * Storybook there embed, message and fetch it.
 */
export function createWorkspaceStorybook(env: NodeJS.ProcessEnv): StorybookConfig {
  const tailnet = readTailnet(env);
  return {
    stories: ['../src/**/*.stories.tsx'],
    addons: ['@storybook/addon-a11y', '@storybook/addon-themes'],
    framework: '@storybook/react-vite',
    // Storybook passes the allowed hosts to its Vite too.
    core: {disableTelemetry: true, allowedHosts: computeAllowedHosts(tailnet)},
    security: computeStorybookSecurity(tailnet),
    viteFinal: viteConfig => ({
      ...viteConfig,
      server: {...viteConfig.server, cors: computeStorybookCors(tailnet, COMPOSED_STORYBOOK_PORT)}
    })
  };
}
