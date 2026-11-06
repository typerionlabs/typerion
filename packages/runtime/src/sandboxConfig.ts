/*
 * The sandbox pages are built once, with no host in them. Whoever serves them fills one `<meta>` tag
 * with the app origins that may frame and drive them, so a page framed by any other site refuses to
 * start, and no site can run code on the sandbox origin by naming itself as the parent.
 */

import * as v from 'valibot';

/*
 * Constants.
 */

const CONFIG_META_NAME = 'typerion-sandbox-config';

/** The tag as a built page holds it, empty until its server fills it. */
const UNFILLED_TAG = new RegExp(`<meta name="${CONFIG_META_NAME}" content=""\\s*/?>`, 'g');

/*
 * Schemas.
 */

const originSchema = v.pipe(
  v.string(),
  v.check(
    text => URL.parse(text)?.origin === text,
    'An app origin is an origin, such as https://typerion.dev.'
  )
);

const sandboxConfigSchema = v.strictObject({appOrigins: v.pipe(v.array(originSchema), v.minLength(1))});

/*
 * Helpers.
 */

/**
 * `html` with its config tag filled.
 * @throws When the config isn't valid, or the page has no unfilled tag, or more than one.
 */
export function fillSandboxConfig(html: string, config: {readonly appOrigins: readonly string[]}): string {
  const parsed = v.safeParse(sandboxConfigSchema, config);
  if (!parsed.success) {
    throw new Error(`The sandbox config isn't valid: ${parsed.issues[0].message}`);
  }
  const tags = html.match(UNFILLED_TAG) ?? [];
  if (tags.length !== 1) {
    throw new Error(
      `A sandbox page has one unfilled ${CONFIG_META_NAME} tag, and this one has ${tags.length}.`
    );
  }
  const content = JSON.stringify(parsed.output).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return html.replace(UNFILLED_TAG, `<meta name="${CONFIG_META_NAME}" content="${content}" />`);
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

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
