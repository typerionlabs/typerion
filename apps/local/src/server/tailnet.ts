/*
 * The tailnet the dev server also answers on, as the repo's dev script names it. The script serves this
 * machine's tailnet name on a proxy to the loopback, so the servers here only learn the one more name
 * they answer under, and the scheme a page there was reached by.
 */

import {isIP} from 'node:net';

import * as v from 'valibot';

/*
 * Constants.
 */

/** Set by the dev script to the tailnet's base URL, such as `https://mac.tail1234.ts.net`. */
const TAILNET_URL_SETTING = 'TYPERION_TAILNET_URL';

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
 * The tailnet `env` names, or `undefined` when the dev script serves none. Read once, as the dev
 * server's config loads.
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
