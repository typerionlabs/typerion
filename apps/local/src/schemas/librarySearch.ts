import * as v from 'valibot';

/*
 * Constants.
 */

/** Longer than any name a cell shares, so a longer one is no definition's. */
const MAX_DEFINITION_LENGTH = 128;

/** A name as TypeScript, Python or R writes one. R's may hold or start with a dot. */
const DEFINITION_NAME = /^[\p{L}_$.][\p{L}\p{N}_$.]*$/u;

/*
 * Schemas.
 */

/** A definition another notebook's Go to definition names, which a library article shows. */
export const definitionNameSchema = v.pipe(
  v.string(),
  v.maxLength(MAX_DEFINITION_LENGTH),
  v.regex(DEFINITION_NAME)
);

/*
 * Helpers.
 */

/** A library page's search: its linked definition, or none for anything else, malformed included. */
export function readLibrarySearch(search: Record<string, unknown>): {readonly definition?: string} {
  const parsed = v.safeParse(definitionNameSchema, search['definition']);
  return parsed.success ? {definition: parsed.output} : {};
}
