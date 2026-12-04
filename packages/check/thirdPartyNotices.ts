import {readdirSync, readFileSync} from 'node:fs';

/*
 * Constants.
 */

/** A module path's last `node_modules/<name>` or `node_modules/@scope/<name>`, and the folder it ends at. */
const PACKAGE_PATH = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//;

/** The names a package's licence goes by, such as `LICENSE`, `license.md` or `LICENSE-MIT.txt`. */
const LICENSE_FILE = /^(licen[cs]e|copying)([-.][\w.-]*)?$/i;

/** Data the library's notebooks carry, credited whenever the bundle holds the notebook. */
const DATA_NOTICES: readonly {readonly module: RegExp; readonly notice: string}[] = [
  {
    module: /\/library\/src\/notebooks\/stars\.typerion\.md(\?|$)/,
    notice: [
      '## HYG Database, version 4.0 (CC BY-SA 4.0)',
      '',
      'Data, not code: the 1,601 bright stars in the bundled `typerion:examples/stars` notebook, adapted',
      'from the HYG Database by David Nash, https://codeberg.org/astronexus/hyg. It is shared under',
      'CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/, and so is the adapted data.',
      ''
    ].join('\n')
  }
];

/**
 * `THIRD_PARTY_NOTICES.md` for a bundle of `moduleIds`: each npm package among them, with its licence
 * text, as the licences ask of a copy, then any licensed data a bundled notebook carries. Other
 * workspace modules sit outside `node_modules` and need none.
 * @sideEffect Reads each package's `package.json` and licence file.
 */
export function computeThirdPartyNotices(
  moduleIds: readonly string[],
  licenseTexts: Readonly<Record<string, string>> = {}
): string {
  const packageDirs = new Set(
    moduleIds.flatMap(id => PACKAGE_PATH.exec(id.replaceAll('\\', '/'))?.[1] ?? [])
  );
  const notices = [...packageDirs]
    .map(dir => describePackage(dir, licenseTexts))
    .toSorted((left, right) => left.localeCompare(right));
  const dataNotices = DATA_NOTICES.filter(({module}) => moduleIds.some(id => module.test(id))).map(
    ({notice}) => notice
  );
  return [
    '# Third-party notices',
    '',
    '`cli.js` bundles these npm packages, each under its own licence.',
    '',
    ...notices,
    ...dataNotices
  ].join('\n');
}

/*
 * Helpers.
 */

/** @sideEffect Reads `dir`'s `package.json` and licence file. */
function describePackage(dir: string, licenseTexts: Readonly<Record<string, string>>): string {
  const {name, version, license} = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as {
    readonly name: string;
    readonly version: string;
    readonly license?: unknown;
  };
  if (typeof license !== 'string') {
    throw new Error(
      `${name}@${version} names no licence in its package.json, so the bundle can't credit it.`
    );
  }
  const supplied = licenseTexts[`${name}@${version}`];
  const text = supplied ?? readLicense(dir, name, version);
  return [`## ${name}@${version} (${license})`, '', '```text', text, '```', ''].join('\n');
}

/** @sideEffect Reads the licence a package ships, refusing a bundle that couldn't credit its source. */
function readLicense(dir: string, name: string, version: string): string {
  const licenseFile = readdirSync(dir).find(file => LICENSE_FILE.test(file));
  if (licenseFile === undefined) {
    throw new Error(`${name}@${version} ships no licence text, so the bundle can't credit it.`);
  }
  return readFileSync(`${dir}/${licenseFile}`, 'utf8').trim();
}
