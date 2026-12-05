import {sourceRecordSchema} from '@typerionlabs/format/schemas';
import * as v from 'valibot';

/*
 * Schemas.
 */

const SourceRecordSchema = v.strictObject({
  ...sourceRecordSchema.entries,
  key: v.pipe(v.string(), v.nonEmpty())
});

const ValueStatusSchema = v.variant('kind', [
  v.strictObject({kind: v.literal('mathematical')}),
  v.strictObject({kind: v.literal('defined')}),
  v.strictObject({kind: v.literal('nominal')}),
  v.strictObject({
    kind: v.literal('derived'),
    expression: v.pipe(v.string(), v.nonEmpty())
  }),
  v.strictObject({
    kind: v.literal('measured'),
    uncertainty: v.pipe(v.number(), v.finite(), v.minValue(0))
  })
]);

const ConstantDefinitionSchema = v.strictObject({
  name: v.pipe(v.string(), v.check(checkIsConstantName, 'Expected an uppercase constant name.')),
  value: v.pipe(v.number(), v.finite()),
  unit: v.string(),
  source: v.string(),
  cites: v.optional(v.string()),
  description: v.string(),
  status: ValueStatusSchema,
  provenance: v.strictObject({
    edition: v.pipe(v.string(), v.nonEmpty()),
    entry: v.pipe(v.string(), v.nonEmpty()),
    entryLabel: v.optional(v.pipe(v.string(), v.nonEmpty())),
    decimal: v.pipe(v.string(), v.nonEmpty()),
    retrieved: v.optional(v.pipe(v.string(), v.isoDate()))
  })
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
