/** Matches CodeMirror's `Mod` resolution, including Safari's iOS keyboard behavior. */
export function readKeyboardPlatform(
  browser:
    | Pick<Navigator, 'platform' | 'userAgent' | 'vendor' | 'maxTouchPoints'>
    | undefined = typeof navigator === 'undefined' ? undefined : navigator
): 'mac' | 'windows' | 'linux' {
  if (browser === undefined) {
    return 'linux';
  }
  const isIos =
    /Apple Computer/.test(browser.vendor) &&
    (/Mobile\/\w+/.test(browser.userAgent) || browser.maxTouchPoints > 2);
  if (isIos || /Mac/.test(browser.platform)) {
    return 'mac';
  }
  return /Win/.test(browser.platform) ? 'windows' : 'linux';
}
