import type * as v from 'valibot';

import type {ConstantsSetSchema} from '#/schemas/constants.ts';

/*
 * Types.
 */

export type SourceRecord = Readonly<
  Omit<v.InferOutput<typeof ConstantsSetSchema>['sources'][number], 'authors'>
> & {
  readonly authors: readonly string[];
};

export type ConstantDefinition = Readonly<
  Omit<v.InferOutput<typeof ConstantsSetSchema>['constants'][number], 'status' | 'provenance'>
> & {
  readonly status: Readonly<v.InferOutput<typeof ConstantsSetSchema>['constants'][number]['status']>;
  readonly provenance: Readonly<v.InferOutput<typeof ConstantsSetSchema>['constants'][number]['provenance']>;
};

export type ConstantsSet = Readonly<
  Omit<v.InferOutput<typeof ConstantsSetSchema>, 'constants' | 'sources'>
> & {
  readonly constants: readonly ConstantDefinition[];
  readonly sources: readonly SourceRecord[];
};

export type ConstantMatch = {
  readonly set: ConstantsSet;
  readonly constants: readonly ConstantDefinition[];
};
