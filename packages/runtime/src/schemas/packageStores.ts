/*
 * Where a language's pinned package archives may also be fetched, and how a host's option naming them
 * is checked. It stands apart from the runtime's messages, which are far heavier to load.
 */

import * as v from 'valibot';

import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';

/*
 * Constants.
 */

/** The hosts a plain `http` package store may be on, since nothing leaves the machine. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/*
 * Schemas.
 */

/**
 * A store is used when a language's own source lacks an archive. The lane checks every archive against
 * the lock's hash, so a store is trusted with nothing.
 */
const packageStoreUrlSchema = v.pipe(
  v.string(),
  v.maxLength(MAX_TEXT_LENGTH),
  v.check(
    parseIsBaseAddress,
    'A package store is an https address, or http on a loopback host, with no credentials, query or fragment.'
  )
);

export const packageStoresSchema = v.strictObject({r: v.optional(packageStoreUrlSchema)});

/*
 * Inferred types.
 */

export type PackageStores = v.InferOutput<typeof packageStoresSchema>;

/*
 * Helpers.
 */

/**
 * The typed package stores of a host's option, or `undefined` for none. Validates once, where the option
 * is first read, so a malformed address fails there instead of being dropped by the sandbox.
 * @param name What to call the option in the error, such as the environment variable it came from.
 * @throws When a store isn't a base address, naming the option.
 */
export function parsePackageStores(
  stores: PackageStores | undefined,
  name = "The runtime's packageStores option"
): PackageStores | undefined {
  if (stores === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(packageStoresSchema, stores);
  if (!parsed.success) {
    throw new Error(`${name} can't be used: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

/**
 * Whether `value` is an address archives may be fetched under: absolute, `https` (or `http` on a
 * loopback host), with no credentials, query or fragment. A trailing slash is optional, since readers
 * add the folder they need after dropping one.
 */
function parseIsBaseAddress(value: string): boolean {
  const url = URL.parse(value);
  if (url === null || url.username !== '' || url.password !== '' || /[?#]/.test(value)) {
    return false;
  }
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname));
}
