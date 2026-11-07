/*
 * The tailnet a dev server also answers on, as the repo's dev launchers name it. A launcher serves this
 * machine's tailnet name on a proxy to the loopback, so a server only learns the one more name it
 * answers under, and the scheme a page there was reached by.
 */

import {isIP} from 'node:net';

import * as v from 'valibot';

/*
 * Constants.
 */

/** Set by a dev launcher to the tailnet's base URL, such as `https://mac.tail1234.ts.net`. */
const TAILNET_URL_SETTING = 'TYPERION_TAILNET_URL';

/** Vite's own default for `server.cors`: any loopback origin, at any port. */
const LOOPBACK_ORIGIN = /^https?:\/\/(?:(?:[^:]+\.)?localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

/** A DNS name of plain letters, digits, dots and hyphens, which a host allowlist compares as it is. */
const PLAIN_HOSTNAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/*
 * Schemas.
 */

/**
 * An http or https URL of a plain tailnet name and nothing more, so a typo never widens what the
 * servers answer: no IP, port, path, credentials, capitals or trailing dot.
 */
const tailnetSchema = v.pipe(
  v.string(),
  v.check(
    checkIsTailnetUrl,
    `\`${TAILNET_URL_SETTING}\` must be a tailnet name's URL, such as https://mac.tail1234.ts.net.`
  ),
  v.transform(setting => {
    const url = new URL(setting);
    const protocol = url.protocol === 'https:' ? 'https:' : 'http:';
    return {protocol, hostname: url.hostname} as const;
  })
);

/*
 * Inferred types.
 */

/** This machine's name on the tailnet, and whether the proxy serves it over HTTPS. */
export type Tailnet = v.InferOutput<typeof tailnetSchema>;

/*
 * Helpers.
 */

/**
 * The tailnet `env` names, or `undefined` when no launcher serves one. Read once, as a dev server's
 * config loads.
 * @throws When the setting isn't a tailnet name's URL, naming the variable.
 */
export function readTailnet(env: NodeJS.ProcessEnv): Tailnet | undefined {
  const setting = env[TAILNET_URL_SETTING];
  if (setting === undefined || setting === '') {
    return undefined;
  }
  const parsed = v.safeParse(tailnetSchema, setting);
  if (!parsed.success) {
    throw new Error(`${parsed.issues[0].message} It is "${setting}".`);
  }
  return parsed.output;
}

/**
 * The names a dev server answers beside the loopback's, for its `allowedHosts`: the tailnet's name when
 * one is served, and none otherwise. A server refuses any other name, which keeps DNS rebinding out.
 */
export function computeAllowedHosts(tailnet: Tailnet | undefined): string[] {
  return tailnet === undefined ? [] : [tailnet.hostname];
}

/**
 * A workspace Storybook's `security`, so a composed Storybook on the tailnet can show it. In dev,
 * Storybook 10 lets only its own origin or a loopback page embed and message it, and the composer on
 * the tailnet is neither. Storybook has no list of allowed origins, so while a tailnet is served any
 * page, on this machine or any tailnet device, may embed and message this Storybook, its manager
 * included, over loopback too. Off the tailnet, both protections stay on.
 */
export function computeStorybookSecurity(tailnet: Tailnet | undefined): {
  readonly insecureRemoteIframeEmbed: boolean;
  readonly insecureIframeMessaging: boolean;
} {
  const isServedOnTailnet = tailnet !== undefined;
  return {insecureRemoteIframeEmbed: isServedOnTailnet, insecureIframeMessaging: isServedOnTailnet};
}

/**
 * A workspace Storybook's `server.cors`: Vite's own loopback default, and the composed Storybook's
 * tailnet origin, at `composerPort`, when a tailnet is served. The composer asks each ref for optional
 * files that may 404, and without its origin here the browser reports each 404 as a CORS error.
 */
export function computeStorybookCors(
  tailnet: Tailnet | undefined,
  composerPort: number
): {origin: (RegExp | string)[]} {
  if (tailnet === undefined) {
    return {origin: [LOOPBACK_ORIGIN]};
  }
  return {origin: [LOOPBACK_ORIGIN, computeTailnetOrigin(tailnet, composerPort)]};
}

/** The origin a server at `port` has on the tailnet. */
export function computeTailnetOrigin(tailnet: Tailnet, port: number): string {
  return `${tailnet.protocol}//${tailnet.hostname}:${port}`;
}

function checkIsTailnetUrl(setting: string): boolean {
  const url = URL.parse(setting);
  if (url === null || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return false;
  }
  const isBare = `${url.protocol}//${url.hostname}` === setting.replace(/\/$/, '');
  return isBare && PLAIN_HOSTNAME.test(url.hostname) && isIP(url.hostname) === 0;
}
