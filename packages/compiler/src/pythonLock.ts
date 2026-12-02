import type {LockEntry} from '@typerionlabs/format';
import {PythonPackageError} from '@typerionlabs/python/errors';
import {computeSha256} from '@typerionlabs/python/hash';
import {normalizePythonPackageName} from '@typerionlabs/python/names';

const CLOSURE_DOMAIN = 'typerion:pypi-closure:1\n';
const CLOSURE_ENCODER = new TextEncoder();

/** Canonical checksum of resolver-written metadata, not proof of semantic completeness. */
export async function computePythonClosureDigest(
  pins: Iterable<readonly [string, LockEntry]>
): Promise<string> {
  const entries: [string, string, string, boolean][] = [];
  for (const [name, pin] of pins) {
    if (pin.sha256 === undefined) {
      throw new PythonPackageError(
        'unlocked',
        `The saved Python packages have no SHA-256 for ${name}. Open the notebook in the browser to resolve its Python packages again, then save it.`
      );
    }
    entries.push([
      normalizePythonPackageName(name),
      pin.version,
      pin.sha256.toLowerCase(),
      pin.isRoot === true
    ]);
  }
  entries.sort(([left], [right]) => {
    if (left < right) {
      return -1;
    }
    return left > right ? 1 : 0;
  });
  return computeSha256(CLOSURE_ENCODER.encode(CLOSURE_DOMAIN + JSON.stringify(entries)), 'hex');
}

/** Refuses edited or partial closure metadata before acquiring its wheels. */
export async function checkPythonClosureDigest(pins: ReadonlyMap<string, LockEntry>): Promise<string> {
  const digest = await computePythonClosureDigest(pins);
  for (const pin of pins.values()) {
    if (pin.isRoot === true && pin.closureSha256?.toLowerCase() !== digest) {
      throw new PythonPackageError(
        'unlocked',
        'The saved Python packages have a missing or mismatched SHA-256. Open the notebook in the browser to resolve its Python packages again, then save it.'
      );
    }
  }
  return digest;
}
