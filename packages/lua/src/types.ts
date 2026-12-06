/*
 * Types.
 */

export type FetchFile = (
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1]
) => ReturnType<typeof fetch>;

/**
 * Keeps downloaded files by their SHA-256, so a file a lock pins downloads once. A reader verifies the
 * bytes against the pin before using them, so the store itself is never trusted.
 */
export type PinnedFileStore = {
  readonly read: (sha256: string) => Promise<Uint8Array | undefined>;
  readonly write: (sha256: string, bytes: Uint8Array) => Promise<void>;
};
