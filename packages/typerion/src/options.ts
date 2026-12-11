import * as v from 'valibot';

/*
 * Types.
 */

export type Options =
  | {
      readonly kind: 'serve';
      readonly port: number;
      readonly browser: 'open' | 'leave';
      /** The folder whose notebook files the app keeps, as given, or `undefined` for the browser's own. */
      readonly folder: string | undefined;
    }
  | {readonly kind: 'help'}
  | {readonly kind: 'version'}
  | {readonly kind: 'invalid'; readonly reason: string};

/*
 * Constants.
 */

/** Apart from the repository's dev server, so both can run at once. */
const DEFAULT_PORT = 5280;

/** The sandboxes and the runtime files origin take the two ports after the app's. */
const MAX_APP_PORT = 65_533;

const PORT_FLAG = '--port';

const NO_OPEN_FLAG = '--no-open';

const FLAG_PREFIX = '--';

export const USAGE =
  'Usage: npx @typerionlabs/typerion [folder] [--port <port>] [--no-open]\n' +
  'folder         Keep notebooks as files in this folder, such as . for the current one.\n' +
  `--port <port>  The app's port, ${DEFAULT_PORT} by default. Its sandboxes and runtime files take the next two.\n` +
  "--no-open      Don't open a browser.\n" +
  '--version      Print the version.';

/*
 * Schemas.
 */

const portSchema = v.pipe(
  v.string(),
  v.regex(/^\d+$/, 'It must be a whole number.'),
  v.transform(Number),
  v.minValue(1, 'It must be at least 1.'),
  v.maxValue(MAX_APP_PORT, `It must be at most ${MAX_APP_PORT}, since the next two ports are used too.`)
);

/*
 * Helpers.
 */

/** What the command's arguments ask for, or why they can't be followed. */
export function parseOptions(args: readonly string[]): Options {
  if (args.includes('--help')) {
    return {kind: 'help'};
  }
  if (args.includes('--version')) {
    return {kind: 'version'};
  }
  const portIndex = args.indexOf(PORT_FLAG);
  const port = portIndex < 0 ? String(DEFAULT_PORT) : args[portIndex + 1];
  const rest = args.filter(
    (_arg, index) => portIndex < 0 || (index !== portIndex && index !== portIndex + 1)
  );
  const unknown = rest.find(arg => arg !== NO_OPEN_FLAG && arg.startsWith(FLAG_PREFIX));
  if (unknown !== undefined) {
    return {kind: 'invalid', reason: `Unknown argument: ${unknown}.`};
  }
  const [folder, extra] = rest.filter(arg => !arg.startsWith(FLAG_PREFIX));
  if (extra !== undefined) {
    return {kind: 'invalid', reason: `Unknown argument: ${extra}.`};
  }
  if (port === undefined) {
    return {kind: 'invalid', reason: `${PORT_FLAG} needs a port.`};
  }
  const parsed = v.safeParse(portSchema, port);
  if (!parsed.success) {
    return {kind: 'invalid', reason: `${PORT_FLAG} ${port} can't be used: ${parsed.issues[0].message}`};
  }
  return {
    kind: 'serve',
    port: parsed.output,
    browser: args.includes(NO_OPEN_FLAG) ? 'leave' : 'open',
    folder
  };
}
