import * as v from 'valibot';

/*
 * Types.
 */

type PortSetting = {
  readonly name: string;
  readonly defaultPort: number;
  readonly maximum: number;
};

/*
 * Constants.
 */

/** Local test servers stay outside the privileged range. */
const MIN_TEST_PORT = 1024;

const MAX_TCP_PORT = 65_535;

/** A page and its sandbox reserve adjacent ports. */
const MAX_PAIRED_PORT = MAX_TCP_PORT - 1;

const E2E_PORT: PortSetting = {
  name: 'TYPERION_E2E_PORT',
  defaultPort: 5390,
  maximum: MAX_PAIRED_PORT
};

const RUNTIME_TEST_PORT: PortSetting = {
  name: 'TYPERION_RUNTIME_TEST_PORT',
  defaultPort: 63_316,
  maximum: MAX_TCP_PORT
};

/** Apart from the runtime's, so the two packages' browser suites run at once. */
const PYTHON_TEST_PORT: PortSetting = {
  name: 'TYPERION_PYTHON_TEST_PORT',
  defaultPort: 63_319,
  maximum: MAX_TCP_PORT
};

const EDITOR_TEST_PORT: PortSetting = {
  name: 'TYPERION_EDITOR_TEST_PORT',
  defaultPort: 63_317,
  maximum: MAX_PAIRED_PORT
};

/*
 * Schemas.
 */

const portSchema = v.pipe(
  v.string(),
  v.regex(/^\d+$/),
  v.transform(Number),
  v.minValue(MIN_TEST_PORT),
  v.maxValue(MAX_TCP_PORT)
);

/*
 * Helpers.
 */

/** The local app's e2e port, leaving the next port for its sandbox. */
export function readE2ePort(env: NodeJS.ProcessEnv): number {
  return readPort(env, E2E_PORT);
}

/** The runtime's native test API port. Its sandbox servers use OS-assigned ports. */
export function readRuntimeTestPort(env: NodeJS.ProcessEnv): number {
  return readPort(env, RUNTIME_TEST_PORT);
}

/** The Python package's browser test API port. */
export function readPythonTestPort(env: NodeJS.ProcessEnv): number {
  return readPort(env, PYTHON_TEST_PORT);
}

/** The editor's native test page port, leaving the next port for its sandbox. */
export function readEditorTestPort(env: NodeJS.ProcessEnv): number {
  return readPort(env, EDITOR_TEST_PORT);
}

/** Empty and omitted settings keep their defaults. Invalid settings name the variable and value. */
function readPort(env: NodeJS.ProcessEnv, setting: PortSetting): number {
  const value = env[setting.name];
  if (value === undefined || value === '') {
    return setting.defaultPort;
  }
  const parsed = v.safeParse(portSchema, value);
  if (!parsed.success || parsed.output > setting.maximum) {
    throw new Error(
      `\`${setting.name}\` must be a whole number from ${MIN_TEST_PORT} to ${setting.maximum}. It is "${value}".`
    );
  }
  return parsed.output;
}
