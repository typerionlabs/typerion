import * as v from 'valibot';

/*
 * Schemas.
 */

const SourceRecordSchema = v.strictObject({
  key: v.pipe(v.string(), v.nonEmpty()),
  authors: v.array(v.string()),
  title: v.string(),
  year: v.optional(v.string()),
  venue: v.optional(v.string()),
  url: v.optional(v.string()),
  doi: v.optional(v.string()),
  licence: v.optional(v.string()),
  note: v.optional(v.string())
});

const ConstantDefinitionSchema = v.strictObject({
  name: v.pipe(v.string(), v.check(checkIsConstantName, 'Expected an uppercase constant name.')),
  value: v.pipe(v.number(), v.finite()),
  unit: v.string(),
  source: v.string(),
  cites: v.optional(v.string()),
  description: v.string()
});

export const ConstantsSetSchema = v.pipe(
  v.strictObject({
    workspace: v.string(),
    name: v.string(),
    title: v.string(),
    summary: v.string(),
    constants: v.array(ConstantDefinitionSchema),
    sources: v.array(SourceRecordSchema)
  }),
  v.check(set => {
    const names = new Set(set.constants.map(constant => constant.name));
    const keys = new Set(set.sources.map(source => source.key));
    return (
      names.size === set.constants.length &&
      keys.size === set.sources.length &&
      set.constants.every(constant => constant.cites === undefined || keys.has(constant.cites))
    );
  }, 'Constant names and source keys must be unique, and citations must name a source.')
);

/*
 * Helpers.
 */

/** Whether a name can be emitted unchanged as a TypeScript and Python constant. */
export function checkIsConstantName(name: string): boolean {
  return /^[A-Z][A-Z0-9_]*$/u.test(name);
}
