import * as v from 'valibot';

import {controlSnapshotsSchema} from '#/schemas/controls.ts';
import type {ControlSnapshot} from '#/schemas/controls.ts';
import {textSchema} from '#/schemas/outputValues.ts';

export const viewShellSchema = v.strictObject({html: v.string(), css: v.string()});

export const codeCellMetadataSchema = v.strictObject({
  name: textSchema,
  restoreControls: v.optional(controlSnapshotsSchema),
  controlRetention: v.optional(v.literal('reader')),
  viewShell: v.optional(viewShellSchema)
});

/**
 * A cell as a stored reader build holds it. A build is JSON, which can't hold a file control's value,
 * so it never restores controls.
 */
export const readerCellSchema = v.omit(codeCellMetadataSchema, ['restoreControls', 'controlRetention']);

export type CodeCellMetadata = {
  readonly name: string;
  readonly restoreControls?: readonly ControlSnapshot[];
  readonly controlRetention?: 'reader';
  readonly viewShell?: Readonly<v.InferOutput<typeof viewShellSchema>>;
};

export type ReaderCellMetadata = Omit<CodeCellMetadata, 'restoreControls' | 'controlRetention'>;
