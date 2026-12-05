import * as v from 'valibot';

/*
 * Constants.
 */

export const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/*
 * Schemas.
 */

export const luaPackageFilesSchema = v.strictObject({
  modules: v.record(v.string(), v.string()),
  files: v.record(v.string(), v.pipe(v.string(), v.regex(SHA256_PATTERN, 'is not 64 lowercase hex digits.')))
});
