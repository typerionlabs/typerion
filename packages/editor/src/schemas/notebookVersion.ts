import * as v from 'valibot';

/*
 * Schemas.
 */

/** A notebook version's metadata as a store keeps it, read back whatever kept it. */
export const notebookVersionSchema = v.strictObject({
  id: v.pipe(v.string(), v.regex(/^[1-9]\d*$/)),
  capturedAt: v.pipe(v.number(), v.finite()),
  reason: v.picklist(['automatic', 'before-revert', 'revert', 'conflict', 'other-writer']),
  origin: v.optional(v.string()),
  displayLabel: v.optional(v.string()),
  revertedFrom: v.optional(v.string()),
  isOwnWork: v.optional(v.boolean())
});
