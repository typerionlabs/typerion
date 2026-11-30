import type {NotebookHistoryBundle} from '#/types/host.ts';

/** SHA-256 over a canonical tuple, independent of object key order and omitted optional metadata. */
export async function computeNotebookHistoryDigest(
  bundle: Omit<NotebookHistoryBundle, 'digest'>
): Promise<string> {
  const canonical = JSON.stringify([
    1,
    bundle.notebookId,
    bundle.version,
    bundle.text,
    bundle.historyToken,
    bundle.versions.map(({version, text}) => [
      version.id,
      version.capturedAt,
      version.reason,
      version.origin,
      version.displayLabel,
      version.isOwnWork,
      version.revertedFrom,
      text
    ])
  ]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
