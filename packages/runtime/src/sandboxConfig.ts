/*
 * The sandbox pages are built once, with no host in them. Whoever serves them fills one `<meta>` tag
 * with the app origins that may frame and drive them, so a page framed by any other site refuses to
 * start, and no site can run code on the sandbox origin by naming itself as the parent.
 */

import * as v from 'valibot';

import {RUNTIME_PAGE_PATH} from '#/frames.ts';

/*
 * Constants.
 */

const CONFIG_META_NAME = 'typerion-sandbox-config';

/** The pages that hold the config tag, which their server fills. The rest are served as built. */
export const CONFIGURED_PAGE_PATHS: readonly string[] = [RUNTIME_PAGE_PATH];

/**
 * A host of plain letters, digits, dots and hyphens. A URL parser accepts more, such as `*` or `;`,
 * which in a `frame-ancestors` source would widen whom it lets frame the page.
 */
const PLAIN_HOST = /^[a-z0-9.-]+$/;

/** The tag as a built page holds it, empty until its server fills it. */
const UNFILLED_TAG = new RegExp(`<meta name="${CONFIG_META_NAME}" content=""\\s*/?>`, 'g');

/*
 * Schemas.
 */

const originSchema = v.pipe(
  v.string(),
  v.check(checkIsPlainOrigin, 'An app origin is an origin with a plain host, such as https://typerion.dev.')
);

const sandboxConfigSchema = v.strictObject({appOrigins: v.pipe(v.array(originSchema), v.minLength(1))});

/*
 * Inferred types.
 */

export type SandboxConfig = v.InferOutput<typeof sandboxConfigSchema>;

/*
 * Helpers.
 */

/**
 * `html` with its config tag filled.
 * @throws When the config isn't valid, or the page has no unfilled tag, or more than one.
 */
export function fillSandboxConfig(html: string, config: SandboxConfig): string {
  const checked = checkSandboxConfig(config);
  const tags = html.match(UNFILLED_TAG) ?? [];
  if (tags.length !== 1) {
    throw new Error(
      `A sandbox page has one unfilled ${CONFIG_META_NAME} tag, and this one has ${tags.length}.`
    );
  }
  const content = JSON.stringify(checked).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  // A function, so a `$` in the content stays text rather than a replacement pattern.
  return html.replace(UNFILLED_TAG, () => `<meta name="${CONFIG_META_NAME}" content="${content}" />`);
}

/**
 * The `Content-Security-Policy` a server sends with every sandbox page, so a browser refuses to frame
 * one on any other site before a script of it runs.
 * @throws When the config isn't valid.
 */
export function computeFrameAncestors(config: SandboxConfig): string {
  return `frame-ancestors ${checkSandboxConfig(config).appOrigins.join(' ')}`;
}

/**
 * The app origins the page's server allows.
 * @throws When the page's tag is missing, unfilled or not valid, so an unconfigured sandbox never starts.
 */
export function readAllowedAppOrigins(page: Document): readonly string[] {
  const content = page.querySelector(`meta[name="${CONFIG_META_NAME}"]`)?.getAttribute('content') ?? '';
  const parsed = v.safeParse(sandboxConfigSchema, parseJson(content));
  if (!parsed.success) {
    throw new Error(`This sandbox page has no valid ${CONFIG_META_NAME} tag, so it takes no app's messages.`);
  }
  return parsed.output.appOrigins;
}

/** @throws When the config isn't valid, naming why. */
function checkSandboxConfig(config: SandboxConfig): SandboxConfig {
  const parsed = v.safeParse(sandboxConfigSchema, config);
  if (!parsed.success) {
    throw new Error(`The sandbox config isn't valid: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

/** An http or https origin as a URL writes it, on a plain host, so no IPv6 literal either. */
function checkIsPlainOrigin(text: string): boolean {
  const url = URL.parse(text);
  const isWeb = url?.protocol === 'https:' || url?.protocol === 'http:';
  return isWeb && url.origin === text && PLAIN_HOST.test(url.hostname);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
