/*
 * The messages on a runtime files port, between a sandbox frame and the page on the shared origin. Each
 * end parses what arrives, since the frame's origin runs notebook code and the page's is another site.
 */

import * as v from 'valibot';

/*
 * Schemas.
 */

/** Pairs a request with its answers, since a frame may ask for several files at once. */
const requestIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** One file, by its `<runtime>/<name>` key, such as `webr/R.wasm`. */
export const runtimeFileRequestSchema = v.strictObject({id: requestIdSchema, key: v.string()});

/**
 * `accepted` as soon as the page takes a request, so a frame can tell a slow download from a page that
 * never answers, then `progress` as bytes arrive, so it can tell a slow download from one that stopped,
 * then the bytes, transferred, or why there are none.
 */
export const runtimeFileAnswerSchema = v.union([
  v.strictObject({id: requestIdSchema, accepted: v.literal(true)}),
  v.strictObject({id: requestIdSchema, progress: v.pipe(v.number(), v.safeInteger(), v.minValue(0))}),
  v.strictObject({id: requestIdSchema, bytes: v.instance(ArrayBuffer)}),
  v.strictObject({id: requestIdSchema, error: v.string()})
]);

/** Any message that names a request, so a malformed answer still ends the request it names. */
export const answerIdSchema = v.object({id: requestIdSchema});

/*
 * Inferred types.
 */

export type RuntimeFileRequest = v.InferOutput<typeof runtimeFileRequestSchema>;

export type RuntimeFileAnswer = v.InferOutput<typeof runtimeFileAnswerSchema>;
