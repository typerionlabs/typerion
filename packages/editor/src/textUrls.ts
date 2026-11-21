import * as mdurl from 'mdurl';
import punycode from 'punycode.js';

/*
 * Constants.
 */

// Match MarkdownIt's native scheme policy, including its raster-data-image exception.
const UNSAFE_SCHEME = /^(?:vbscript|javascript|file|data):/;
const RASTER_DATA_IMAGE = /^data:image\/(?:gif|png|jpeg|webp);/;
const SPACE_CODE_POINT = 0x20;
const DELETE_CODE_POINT = 0x7f;
const LAST_CONTROL_CODE_POINT = 0x9f;
const HOSTNAME_PROTOCOLS = ['http:', 'https:', 'mailto:'];
const ENCODED_URL_PARTS = ['auth', 'hostname', 'pathname', 'search', 'hash'] as const;

/*
 * Helpers.
 */

/** Static and live Markdown destinations share one policy, without loading the Markdown engine. */
export function parseIsSafeTextUrl(url: string): boolean {
  for (let index = 0; index < url.length; index += 1) {
    const codeUnit = url.charCodeAt(index);
    if (
      codeUnit < SPACE_CODE_POINT ||
      (codeUnit >= DELETE_CODE_POINT && codeUnit <= LAST_CONTROL_CODE_POINT)
    ) {
      return false;
    }
  }
  const normalized = url.trim().toLowerCase();
  return !UNSAFE_SCHEME.test(normalized) || RASTER_DATA_IMAGE.test(normalized);
}

/** MarkdownIt's destination normalization, using only its URL helpers in prepared readers. */
export function normalizeTextUrl(url: string): string {
  const parsed = mdurl.parse(url, true);
  if (parsed.hostname && (!parsed.protocol || HOSTNAME_PROTOCOLS.includes(parsed.protocol))) {
    try {
      parsed.hostname = punycode.toASCII(parsed.hostname);
    } catch {
      // Match MarkdownIt's fallback for malformed internationalized domain names.
    }
  }
  for (const part of ENCODED_URL_PARTS) {
    const value = parsed[part];
    if (value) {
      parsed[part] = mdurl.encode(value);
    }
  }
  return mdurl.format(parsed);
}
