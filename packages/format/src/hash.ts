const SHA_256_ALGORITHM = 'SHA-256';

/** The lowercase SHA-256 of the exact UTF-8 text, including its line endings. */
export async function computeTextSha256(text: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest(SHA_256_ALGORITHM, new TextEncoder().encode(text))
  );
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}
