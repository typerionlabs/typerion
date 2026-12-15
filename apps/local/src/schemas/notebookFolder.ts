/*
 * What the app's page and its server say to each other about a folder of notebooks. A notebook's id is
 * its file's path inside the folder, with `/` between its parts.
 */

import {notebookVersionSchema} from '@typerionlabs/editor/versions';
import * as v from 'valibot';

/*
 * Constants.
 */

export const NOTEBOOK_FILE_SUFFIX = '.typerion.md';

/** Far past any real path, so a request can't make the server walk an unbounded one. */
const MAX_PATH_LENGTH = 1024;

/**
 * Characters no part of a notebook's path holds besides control characters: a separator or a drive's colon.
 */
const UNSAFE_CHARACTERS: readonly string[] = ['\\', ':'];

const FIRST_PRINTABLE_CODE = 0x20;

/*
 * Schemas.
 */

/**
 * A notebook file's path inside the folder: relative, with no empty, `.` or `..` part, and no part that
 * starts with a dot, so a path names only a file the folder's listing could show.
 */
export const notebookPathSchema = v.pipe(
  v.string(),
  v.maxLength(MAX_PATH_LENGTH),
  v.check(checkIsNotebookPath, `It must be a ${NOTEBOOK_FILE_SUFFIX} file's path inside the folder.`)
);

const notebookSummarySchema = v.strictObject({
  id: notebookPathSchema,
  title: v.string(),
  editedAt: v.number(),
  detail: v.optional(v.string())
});

export const notebookListSchema = v.strictObject({notebooks: v.array(notebookSummarySchema)});

export const notebookTextSchema = v.strictObject({text: v.string(), version: v.string()});

export const refusalSchema = v.strictObject({message: v.string()});

export const saveAnswerSchema = v.variant('kind', [
  v.strictObject({
    kind: v.literal('saved'),
    version: v.string(),
    /** Where the notebook is now, when that isn't the path the save named. */
    id: v.optional(notebookPathSchema),
    versionCaptureError: v.optional(v.string())
  }),
  v.strictObject({kind: v.literal('conflict'), current: v.string()}),
  v.strictObject({kind: v.literal('refused'), message: v.string()})
]);

export const removeAnswerSchema = v.variant('kind', [
  v.strictObject({kind: v.literal('removed')}),
  v.strictObject({kind: v.literal('changed'), version: v.string()})
]);

export const createdSchema = v.strictObject({id: notebookPathSchema, version: v.string()});

const versionReasonSchema = v.picklist(['automatic', 'before-revert', 'revert', 'conflict', 'other-writer']);

const versionRefusalSchema = v.strictObject({kind: v.literal('refused'), message: v.string()});

export const versionListAnswerSchema = v.variant('kind', [
  v.strictObject({kind: v.literal('ok'), value: v.array(notebookVersionSchema)}),
  versionRefusalSchema
]);

/** A version's text, or no `value` for a version the history no longer holds. */
export const versionTextAnswerSchema = v.variant('kind', [
  v.strictObject({kind: v.literal('ok'), value: v.optional(v.string())}),
  versionRefusalSchema
]);

export const captureAnswerSchema = v.variant('kind', [
  v.strictObject({kind: v.literal('captured')}),
  v.strictObject({kind: v.literal('conflict'), current: v.string()}),
  versionRefusalSchema
]);

const captureSchema = v.strictObject({reason: versionReasonSchema, origin: v.optional(v.string())});

export const saveRequestSchema = v.strictObject({
  id: notebookPathSchema,
  text: v.string(),
  over: v.string(),
  capture: v.optional(captureSchema)
});

export const createRequestSchema = v.strictObject({text: v.string(), id: v.optional(notebookPathSchema)});

export const removeRequestSchema = v.strictObject({
  id: notebookPathSchema,
  over: v.optional(v.string()),
  historyOver: v.optional(v.string())
});

export const captureRequestSchema = v.strictObject({
  id: notebookPathSchema,
  text: v.string(),
  over: v.string(),
  capture: captureSchema
});

export const revertRequestSchema = v.strictObject({
  id: notebookPathSchema,
  versionId: v.string(),
  over: v.string()
});

/** The notebooks a change on disk touched, or none named when the server can't tell which. */
export const folderChangeSchema = v.strictObject({ids: v.array(notebookPathSchema)});

/*
 * Inferred types.
 */

export type NotebookFolderSummary = v.InferOutput<typeof notebookSummarySchema>;

/*
 * Helpers.
 */

export function checkIsNotebookPath(path: string): boolean {
  if (!path.endsWith(NOTEBOOK_FILE_SUFFIX) || path.length === NOTEBOOK_FILE_SUFFIX.length) {
    return false;
  }
  return path.split('/').every(part => part !== '' && !part.startsWith('.') && checkIsSafePart(part));
}

function checkIsSafePart(part: string): boolean {
  if (UNSAFE_CHARACTERS.some(character => part.includes(character))) {
    return false;
  }
  return Array.from({length: part.length}, (_, index) => part.charCodeAt(index)).every(
    code => code >= FIRST_PRINTABLE_CODE
  );
}
