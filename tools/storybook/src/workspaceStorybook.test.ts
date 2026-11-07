import type {InlineConfig} from 'vite';
import {expect, test} from 'vitest';

import {createWorkspaceStorybook} from '#/workspaceStorybook.ts';

/*
 * Constants.
 */

const TAILNET_ENV = {TYPERION_TAILNET_URL: 'https://mac.tail1234.ts.net'};

/*
 * Tests.
 */

test('off the tailnet, a workspace Storybook keeps Storybook’s defaults and Vite’s loopback CORS', async () => {
  const config = createWorkspaceStorybook({});
  expect(config.core).toMatchObject({allowedHosts: []});
  expect(config.security).toEqual({insecureRemoteIframeEmbed: false, insecureIframeMessaging: false});
  const vite = await applyViteFinal(config, {server: {port: 1}});
  expect(vite.server?.port).toBe(1);
  expect(checkCorsAllows(vite, 'https://mac.tail1234.ts.net:6008')).toBe(false);
});

test('on the tailnet, it answers its name, and lets the composed Storybook there embed and fetch it', async () => {
  const config = createWorkspaceStorybook(TAILNET_ENV);
  expect(config.core).toMatchObject({allowedHosts: ['mac.tail1234.ts.net']});
  expect(config.security).toEqual({insecureRemoteIframeEmbed: true, insecureIframeMessaging: true});
  const vite = await applyViteFinal(config, {});
  expect(checkCorsAllows(vite, 'https://mac.tail1234.ts.net:6008')).toBe(true);
  expect(checkCorsAllows(vite, 'https://mac.tail1234.ts.net:5381')).toBe(false);
});

/*
 * Helpers.
 */

async function applyViteFinal(
  config: ReturnType<typeof createWorkspaceStorybook>,
  viteConfig: InlineConfig
): Promise<InlineConfig> {
  if (config.viteFinal === undefined) {
    throw new Error('A workspace Storybook sets `viteFinal`.');
  }
  return config.viteFinal(viteConfig, {} as Parameters<NonNullable<typeof config.viteFinal>>[1]);
}

function checkCorsAllows(viteConfig: InlineConfig, origin: string): boolean {
  const cors = viteConfig.server?.cors;
  if (typeof cors !== 'object' || !Array.isArray(cors.origin)) {
    return false;
  }
  return cors.origin.some(allowed =>
    typeof allowed === 'string' ? allowed === origin : allowed.test(origin)
  );
}
