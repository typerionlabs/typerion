/*
 * Types.
 */

type PathRule =
  | 'outside-data'
  | 'empty-part'
  | 'character'
  | 'dot-first'
  | 'dot-last'
  | 'device-name'
  | 'too-long';

/*
 * Constants.
 */

/**
 * A downloaded folder unpacks under `<name>/data/`, and Windows' path limit is near 260, so a path stays
 * well inside it.
 */
export const MAX_DATA_PATH_LENGTH = 200;

/** The folder beside a notebook's file, so a downloaded folder's files never collide with the notebook. */
const DATA_FOLDER = 'data';

/** Narrow on purpose: loosening the rule later breaks no notebook, but tightening it would. */
const PATH_CHARACTER = /[A-Za-z0-9._-]/;

/** Windows keeps these stems for devices, in any case and with any extension. */
const DEVICE_NAMES: ReadonlySet<string> = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  ...Array.from({length: 10}, (_, index) => `com${index}`),
  ...Array.from({length: 10}, (_, index) => `lpt${index}`)
]);

/** A shortened path keeps a file name this long whole, and cuts a longer one in the middle. */
const SHORTENED_NAME_LENGTH = 40;

const SHORTENED_NAME_END = 16;

/** Shown when a suggestion computed from the author's path would itself break the rule. */
const FALLBACK_PATH = 'data/stars.csv';

const FALLBACK_CHARACTER_PATH = 'data/My-Data.csv';

const FALLBACK_DOT_PATH = 'data/env';

const FALLBACK_TRAILING_DOT_PATH = 'data/stars';

/**
 * Each rule's sentence. The subject is the path in backticks in the lock, or "it" after a caller has
 * named the path.
 */
const PATH_PROBLEMS: Readonly<Record<PathRule, (subject: string, path: string) => string>> = {
  'outside-data': (subject, path) =>
    `${subject} isn't in the notebook's \`data/\` folder. Name it from there, such as \`${suggestPath(`${DATA_FOLDER}/${path}`, FALLBACK_PATH)}\`.`,
  'empty-part': subject =>
    `${subject} has an empty, \`.\` or \`..\` part. Name each folder and then the file, such as \`data/tables/stars.csv\`.`,
  character: (subject, path) =>
    `${subject} has a character a path here can't use. Use unaccented letters, digits, \`.\`, \`_\` and \`-\`, such as \`${suggestPath(replaceCharacters(path), FALLBACK_CHARACTER_PATH)}\`.`,
  'dot-first': (subject, path) =>
    `${subject} starts a part with a dot, which hides it in a downloaded folder. Drop the dot, such as \`${suggestPath(dropLeadingDots(path), FALLBACK_DOT_PATH)}\`.`,
  'dot-last': (subject, path) =>
    `${subject} ends a part with a dot, which Windows removes. Leave the dot off, such as \`${suggestPath(dropTrailingDots(path), FALLBACK_TRAILING_DOT_PATH)}\`.`,
  'device-name': (subject, path) =>
    `${subject} is named \`${findDeviceStem(path) ?? ''}\`, which Windows keeps for a device. Rename it.`,
  'too-long': (subject, path) =>
    `${subject} is ${path.length} characters, and a downloaded folder can't unpack more than ${MAX_DATA_PATH_LENGTH} on Windows. Use a shorter path.`
};

/*
 * Helpers.
 */

/**
 * Why `path` can't name a notebook's file, as words that follow "it", or `undefined` for a valid path. A
 * caller names the path first, such as "`{path}` can't be a file's path: {problem}".
 */
export function findDataPathProblem(path: string): string | undefined {
  const rule = findPathRule(path);
  return rule === undefined ? undefined : PATH_PROBLEMS[rule]('it', path);
}

/** The same problem with the path, shortened to read, as its subject. */
export function describeDataPathProblem(path: string): string | undefined {
  const rule = findPathRule(path);
  return rule === undefined ? undefined : PATH_PROBLEMS[rule](`\`${shortenPath(path)}\``, path);
}

/**
 * A whole sentence naming the first two paths a downloaded folder can't hold side by side, or `undefined`:
 * two that differ only in case, two that spell one folder two ways, or a file named like a folder another
 * path needs.
 */
export function findDataPathCollision(paths: readonly string[]): string | undefined {
  const byFolded = new Map<string, string>();
  for (const path of paths) {
    const earlier = byFolded.get(path.toLowerCase());
    if (earlier !== undefined) {
      return `\`${earlier}\` and \`${path}\` differ only in case, so a downloaded folder can hold only one. Rename one of them.`;
    }
    byFolded.set(path.toLowerCase(), path);
  }
  const folderSpellings = new Map<string, {readonly folder: string; readonly path: string}>();
  for (const path of paths) {
    for (const folder of listFolders(path)) {
      const earlier = folderSpellings.get(folder.toLowerCase());
      if (earlier !== undefined && earlier.folder !== folder) {
        return `\`${earlier.path}\` and \`${path}\` spell one folder two ways, so a downloaded folder can hold only one spelling. Spell it the same in both.`;
      }
      folderSpellings.set(folder.toLowerCase(), {folder, path});
    }
  }
  const fileUnderFolder = new Map(
    paths.flatMap(path => listFolders(path).map(folder => [folder.toLowerCase(), path] as const))
  );
  for (const path of paths) {
    const inside = fileUnderFolder.get(path.toLowerCase());
    if (inside !== undefined) {
      return `\`${path}\` is a file, and \`${inside}\` needs a folder by that name, so a downloaded folder can hold only one. Rename one of them.`;
    }
  }
  return undefined;
}

/** Ordered so the first rule broken is the one an author fixes first. */
function findPathRule(path: string): PathRule | undefined {
  const parts = path.split('/');
  if (parts.length < 2 || parts[0] !== DATA_FOLDER) {
    return 'outside-data';
  }
  if (parts.some(part => part === '' || part === '.' || part === '..')) {
    return 'empty-part';
  }
  if (Array.from(path).some(character => character !== '/' && !PATH_CHARACTER.test(character))) {
    return 'character';
  }
  if (parts.some(part => part.startsWith('.'))) {
    return 'dot-first';
  }
  if (parts.some(part => part.endsWith('.'))) {
    return 'dot-last';
  }
  if (findDeviceStem(path) !== undefined) {
    return 'device-name';
  }
  if (path.length > MAX_DATA_PATH_LENGTH) {
    return 'too-long';
  }
  return undefined;
}

/** A suggestion is shown only when it passes the rule, so a remedy is never itself refused. */
function suggestPath(suggestion: string, fallback: string): string {
  return findPathRule(suggestion) === undefined ? suggestion : fallback;
}

/** Accents come off their letters, and each run of other characters becomes one `-`. */
function replaceCharacters(path: string): string {
  return path
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .replaceAll(/[^A-Za-z0-9._/-]+/g, '-');
}

function dropLeadingDots(path: string): string {
  return path
    .split('/')
    .map(part => part.replace(/^\.+/, ''))
    .join('/');
}

function dropTrailingDots(path: string): string {
  return path
    .split('/')
    .map(part => part.replace(/\.+$/, ''))
    .join('/');
}

/** Each folder a path needs inside `data/`, as `data/tables` for `data/tables/stars.csv`. */
function listFolders(path: string): readonly string[] {
  const parts = path.split('/');
  return parts.slice(1, -1).map((_, index) => parts.slice(0, index + 2).join('/'));
}

/** The first part whose stem, before its first `.`, is a device name, as the author wrote it. */
function findDeviceStem(path: string): string | undefined {
  return path
    .split('/')
    .map(part => part.split('.')[0])
    .find(stem => DEVICE_NAMES.has(stem.toLowerCase()));
}

/** Keeps the path's start and its file name, so a long path still reads in one line. */
function shortenPath(path: string): string {
  if (path.length <= MAX_DATA_PATH_LENGTH) {
    return path;
  }
  const parts = path.split('/');
  const name = parts.at(-1) ?? '';
  const shownName =
    name.length <= SHORTENED_NAME_LENGTH
      ? name
      : `${name.slice(0, SHORTENED_NAME_END)}…${name.slice(-SHORTENED_NAME_END)}`;
  return `${parts[0]}/…/${shownName}`;
}
