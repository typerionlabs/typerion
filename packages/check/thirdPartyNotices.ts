import {readdirSync, readFileSync} from 'node:fs';

/*
 * Constants.
 */

/** A module path's last `node_modules/<name>` or `node_modules/@scope/<name>`, and the folder it ends at. */
const PACKAGE_PATH = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//;

/** The names a package's licence goes by, such as `LICENSE`, `license.md` or `LICENSE-MIT.txt`. */
const LICENSE_FILE = /^(licen[cs]e|copying)([-.][\w.-]*)?$/i;

/**
 * `THIRD_PARTY_NOTICES.md` for a bundle of `moduleIds`: each npm package among them, with its licence
 * text, as the licences ask of a copy. Workspace modules sit outside `node_modules` and need none.
 * @sideEffect Reads each package's `package.json` and licence file.
 */
export function computeThirdPartyNotices(moduleIds: readonly string[]): string {
  const packageDirs = new Set(
    moduleIds.flatMap(id => PACKAGE_PATH.exec(id.replaceAll('\\', '/'))?.[1] ?? [])
  );
  const notices = [...packageDirs].map(describePackage).toSorted((left, right) => left.localeCompare(right));
  return [
    '# Third-party notices',
    '',
    '`cli.js` bundles these npm packages, each under its own licence.',
    '',
    ...notices
  ].join('\n');
}

/*
 * Helpers.
 */

/** @sideEffect Reads `dir`'s `package.json` and licence file. */
function describePackage(dir: string): string {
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
  const licenseFile = readdirSync(dir).find(file => LICENSE_FILE.test(file));
  if (licenseFile === undefined) {
    throw new Error(`${name}@${version} ships no licence text, so the bundle can't credit it.`);
  }
  const text = readFileSync(`${dir}/${licenseFile}`, 'utf8').trim();
  return [`## ${name}@${version} (${license})`, '', '```text', text, '```', ''].join('\n');
}
