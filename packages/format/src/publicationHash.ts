import type {PublishedAttachment} from '#/types/notebook.ts';

/**
 * Hashes the exact raw notebook source and a validated canonical attachment manifest.
 * The manifest must already be sorted by path and contain unique, valid attachments.
 */
export async function computePublishedNotebookHash(
  source: string,
  manifest: readonly PublishedAttachment[]
): Promise<string> {
  const input = `${JSON.stringify(source)}\n${JSON.stringify(manifest, ['path', 'sha256', 'bytes'])}`;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}
