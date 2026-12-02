/*
 * Types.
 */

export type KeyboardPlatform = 'mac' | 'windows' | 'linux';

/*
 * Constants.
 */

/** Selects static key labels before paint without changing markup that React hydrates. */
export const KEYBOARD_PLATFORM_SCRIPT = `if (!document.documentElement.hasAttribute('data-keyboard-platform')) { document.documentElement.setAttribute('data-keyboard-platform', (${readKeyboardPlatform.toString()})()); }`;

/*
 * Helpers.
 */

/** Matches CodeMirror's `Mod` resolution. Requests prefer the platform client hint over the user agent. */
export function readKeyboardPlatform(
  source:
    | Pick<Navigator, 'platform' | 'userAgent' | 'vendor' | 'maxTouchPoints'>
    | {readonly headers: Pick<Headers, 'get'>}
    | undefined = typeof navigator === 'undefined' ? undefined : navigator
): KeyboardPlatform {
  if (source === undefined) {
    return 'linux';
  }
  if ('headers' in source) {
    const hint = source.headers.get('Sec-CH-UA-Platform');
    const platform = hint ?? source.headers.get('User-Agent') ?? '';
    if (/macOS|Macintosh|Mac OS|iOS|iPhone|iPad|iPod/i.test(platform)) {
      return 'mac';
    }
    return /Windows|Win32|Win64/i.test(platform) ? 'windows' : 'linux';
  }
  const isIos =
    /Apple Computer/.test(source.vendor) &&
    (/Mobile\/\w+/.test(source.userAgent) || source.maxTouchPoints > 2);
  if (isIos || /Mac|iPhone|iPad|iPod/.test(source.platform)) {
    return 'mac';
  }
  return /Win/.test(source.platform) ? 'windows' : 'linux';
}

/** The platform's primary modifier, in visible or spoken form. */
export function readModifierKey(
  platform: KeyboardPlatform = readKeyboardPlatform(),
  form: 'symbol' | 'spoken' = 'symbol'
): string {
  if (form === 'spoken') {
    return platform === 'mac' ? 'Command' : 'Control';
  }
  return platform === 'mac' ? '⌘' : 'Ctrl';
}

/** Trusted, platform-neutral markup whose overlapping labels reserve the larger key's width. */
export function writeModifierKeyHtml(): string {
  return `<span data-modifier-key><span data-keyboard="mac">${readModifierKey('mac')}</span><span data-keyboard="other">${readModifierKey('linux')}</span></span>`;
}
