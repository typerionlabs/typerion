/*
 * The sandbox pages are built once, with no host in them. Whoever serves them fills one `<meta>` tag
 * with the app origins that may frame and drive them, so a page framed by any other site refuses to
 * start, and no site can run code on the sandbox origin by naming itself as the parent.
 */

import * as v from 'valibot';

import {
  DISPLAY_PAGE_PATH,
  MESSAGED_PAGE_PATHS,
  RUNTIME_FILES_PAGE_PATH,
  RUNTIME_PAGE_PATH
} from '#/frames.ts';
import {PACKAGE_ORIGIN, PARENT_ORIGIN_PARAM} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const CONFIG_META_NAME = 'typerion-sandbox-config';

/** The pages that hold the config tag, which their server fills. The rest are served as built. */
export const CONFIGURED_PAGE_PATHS = MESSAGED_PAGE_PATHS;

/**
 * A host of plain letters, digits, dots and hyphens. A URL parser accepts more, such as `*` or `;`,
 * which in a `frame-ancestors` source would widen whom it lets frame the page.
 */
const PLAIN_HOST = /^[a-z0-9.-]+$/;

/** Where a display frame loads its chart libraries from, each pinned to its file's hash. */
export const CHART_LIBRARY_ORIGIN = 'https://cdn.jsdelivr.net';

/**
 * A cell's code runs in the runtime's realm and draws into views, so their pages take scripts from the
 * sandbox origin, a cell's own blob modules and code it builds at run time, and no inline script. The
 * Python and R Workers are served with it too: Pyodide and webR run from blobs of their checked files,
 * and `'unsafe-eval'` lets them compile their WebAssembly. Cells may read the web, so it sets no
 * `connect-src`.
 */
const CELL_PAGE_POLICY = "script-src 'self' blob: 'unsafe-eval'";

/**
 * The runtime page also imports the npm packages a cell's module names, each pinned on the package CDN.
 * A package's own imports stay on that origin, so it needs no other script source, and its fetches go
 * where a cell's may.
 */
const RUNTIME_PAGE_POLICY = `${CELL_PAGE_POLICY} ${PACKAGE_ORIGIN}`;

/**
 * A display frame runs only Typerion's code, on figures from notebook code, so it reaches nothing but
 * its own files and its chart libraries' CDN: a figure's styles, pictures and data can't contact any
 * other host. It builds no code at run time either, since Vega interprets every expression.
 */
const DISPLAY_PAGE_POLICY = [
  "default-src 'none'",
  "script-src 'self' blob:",
  `connect-src 'self' ${CHART_LIBRARY_ORIGIN}`,
  'img-src data: blob:',
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ');

/**
 * The shared runtime files origin's page runs only Typerion's code, which reads files of its own origin
 * and nothing else.
 */
const RUNTIME_FILES_PAGE_POLICY = "default-src 'none'; script-src 'self'; connect-src 'self'";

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
 * The `Content-Security-Policy` a server sends with the sandbox file at `pathname`: what its page may
 * load and run, and who may frame it, so a browser refuses to frame one on any other site before a
 * script of it runs.
 * @throws When the config isn't valid.
 */
export function computeSandboxPolicy(pathname: string, config: SandboxConfig): string {
  const frameAncestors = `frame-ancestors ${checkSandboxConfig(config).appOrigins.join(' ')}`;
  return `${readPagePolicy(pathname)}; ${frameAncestors}`;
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

/**
 * The parent the page's URL names, which must be one its server allows. Any page can frame the sandbox
 * and name itself, so the URL alone proves nothing.
 * @throws When the page's tag isn't valid, or its URL names no parent, or one the server doesn't allow,
 * so the page never starts.
 */
export function readParentOrigin(page: Document, pageUrl: string): string {
  const allowedOrigins = readAllowedAppOrigins(page);
  const named = new URL(pageUrl).searchParams.get(PARENT_ORIGIN_PARAM) ?? '';
  if (!allowedOrigins.includes(named)) {
    throw new Error(
      `This sandbox takes messages only from ${allowedOrigins.join(', ')}, and refuses "${named}".`
    );
  }
  return named;
}

function readPagePolicy(pathname: string): string {
  if (pathname === DISPLAY_PAGE_PATH) {
    return DISPLAY_PAGE_POLICY;
  }
  if (pathname === RUNTIME_FILES_PAGE_PATH) {
    return RUNTIME_FILES_PAGE_POLICY;
  }
  return pathname === RUNTIME_PAGE_PATH ? RUNTIME_PAGE_POLICY : CELL_PAGE_POLICY;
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
