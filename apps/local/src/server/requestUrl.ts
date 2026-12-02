import {readTailnet} from '@typerionlabs/config/tailnet';

/*
 * Constants.
 */

const tailnet = readTailnet(process.env);

/*
 * Helpers.
 */

/** The TLS proxy's configured scheme, rather than its plain-HTTP hop to the app. */
export function computeAppRequestUrl(requestUrl: string): URL {
  const url = new URL(requestUrl);
  if (url.hostname === tailnet?.hostname) {
    url.protocol = tailnet.protocol;
  }
  return url;
}
