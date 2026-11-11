import * as v from 'valibot';

import {controlSnapshotsSchema} from '#/schemas/controls.ts';
import type {ControlSnapshot} from '#/schemas/controls.ts';
import {textSchema} from '#/schemas/outputValues.ts';

export const viewShellSchema = v.strictObject({html: v.string(), css: v.string()});

export const codeCellMetadataSchema = v.strictObject({
  name: textSchema,
  restoreControls: v.optional(controlSnapshotsSchema),
  viewShell: v.optional(viewShellSchema)
});

export type CodeCellMetadata = {
  readonly name: string;
  readonly restoreControls?: readonly ControlSnapshot[];
  readonly viewShell?: Readonly<v.InferOutput<typeof viewShellSchema>>;
};
