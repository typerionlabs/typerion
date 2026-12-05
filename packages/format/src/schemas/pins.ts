import * as v from 'valibot';

/*
 * Helpers.
 */

/**
 * Checked on the input, since a record schema takes any object and returns a plain copy, so a date or a
 * map would pass as one with no keys.
 */
export function checkIsPlainObject(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** A table of keys to text, whose one problem is a sentence for an author. */
export function createPinsSchema(
  notTable: string,
  findProblem: (pins: Record<string, unknown>) => string | undefined
) {
  return v.pipe(
    v.custom<Record<string, unknown>>(checkIsPlainObject, notTable),
    v.rawCheck(({dataset, addIssue}) => {
      const problem = dataset.typed ? findProblem(dataset.value) : undefined;
      if (problem !== undefined) {
        addIssue({message: problem});
      }
    }),
    v.record(v.string(), v.string())
  );
}
