/*
 * The port the local app's Playwright run serves on. Each agent session sets its own, so several runs
 * share a machine without taking one another's ports.
 */

import * as v from 'valibot';

/*
 * Constants.
 */

/** Set to the app's port for an e2e run. The app's sandboxes take the next port. */
const E2E_PORT_SETTING = 'TYPERION_E2E_PORT';

/** Apart from the dev server's own port, so a spec runs beside it. */
const DEFAULT_E2E_PORT = 5390;

/** Below this, ports are privileged. */
const MIN_E2E_PORT = 1024;

/** The last port that leaves the next one, the sandboxes', in range. */
const MAX_E2E_PORT = 65_534;

/*
 * Schemas.
 */

const e2ePortSchema = v.pipe(
  v.string(),
  v.regex(/^\d+$/, `\`${E2E_PORT_SETTING}\` must be a whole number.`),
  v.transform(Number),
  v.minValue(MIN_E2E_PORT, `\`${E2E_PORT_SETTING}\` must be at least ${MIN_E2E_PORT}.`),
  v.maxValue(MAX_E2E_PORT, `\`${E2E_PORT_SETTING}\` must be at most ${MAX_E2E_PORT}.`)
);

/*
 * Helpers.
 */

/**
 * The app's port for an e2e run: `env`'s setting, or 5390 when it's unset or empty. Read once, as the
 * Playwright config loads.
 * @throws When the setting isn't a whole number from 1024 to 65534, naming the variable.
 */
export function readE2ePort(env: NodeJS.ProcessEnv): number {
  const setting = env[E2E_PORT_SETTING];
  if (setting === undefined || setting === '') {
    return DEFAULT_E2E_PORT;
  }
  const parsed = v.safeParse(e2ePortSchema, setting);
  if (!parsed.success) {
    throw new Error(`${parsed.issues[0].message} It is "${setting}".`);
  }
  return parsed.output;
}
