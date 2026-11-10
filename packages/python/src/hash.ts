/** SHA-256 in the representation used by a pinned native artifact or wheel. */
export async function computeSha256(
  bytes: ArrayBuffer | Uint8Array<ArrayBuffer>,
  encoding: 'base64' | 'hex'
): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (encoding === 'base64') {
    return btoa(String.fromCodePoint(...digest));
  }
  let hex = '';
  for (const byte of digest) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}
