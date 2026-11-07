/*
 * The Storybooks a composed Storybook shows, as its launcher names them. The browser fetches each
 * ref's index itself, so each URL is one the viewing device reaches: the loopback on this machine,
 * or the tailnet's name when the launcher serves the tailnet.
 */

import * as v from 'valibot';

/*
 * Constants.
 */

/**
 * Set by the Storybook launcher to JSON, such as `{"ui": {"title": "UI", "url": "http://127.0.0.1:6006"}}`.
 */
const REFS_SETTING = 'TYPERION_STORYBOOK_REFS';

/** A ref's id, which Storybook keeps in its URLs. */
const REF_ID = /^[a-z][a-z0-9-]*$/;

/*
 * Schemas.
 */

const refSchema = v.strictObject({
  title: v.pipe(v.string(), v.nonEmpty()),
  url: v.pipe(
    v.string(),
    v.check(checkIsWebOrigin, 'A ref URL is an http or https origin, such as http://127.0.0.1:6006.')
  )
});

const refsSchema = v.pipe(
  v.record(
    v.pipe(v.string(), v.regex(REF_ID, 'A ref id is lowercase letters, digits and hyphens.')),
    refSchema
  ),
  v.check(refs => Object.keys(refs).length > 0, 'A composed Storybook needs at least one ref.')
);

/*
 * Inferred types.
 */

/** Each ref's title and URL, by the id Storybook keeps in its URLs. */
export type StorybookRefs = v.InferOutput<typeof refsSchema>;

/*
 * Helpers.
 */

/**
 * The refs `env` names. Read once, as the composed Storybook's config loads.
 * @throws When the setting is missing or isn't valid refs, naming the variable.
 */
export function readStorybookRefs(env: NodeJS.ProcessEnv): StorybookRefs {
  const setting = env[REFS_SETTING];
  if (setting === undefined || setting === '') {
    throw new Error(`\`${REFS_SETTING}\` is unset. Start the composed Storybook with \`bun run storybook\`.`);
  }
  const parsed = v.safeParse(refsSchema, parseJson(setting));
  if (!parsed.success) {
    throw new Error(`\`${REFS_SETTING}\` isn't valid: ${parsed.issues[0].message} It is ${setting}.`);
  }
  return parsed.output;
}

function checkIsWebOrigin(text: string): boolean {
  const url = URL.parse(text);
  return (url?.protocol === 'https:' || url?.protocol === 'http:') && url.origin === text;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
