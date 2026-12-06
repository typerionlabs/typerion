import {INLINE_CODE_CLASS} from '@typerionlabs/ui/inline-code';

/*
 * Constants.
 */

/**
 * What a library address that holds nothing is called, in its bar, its heading and its tab. A route's
 * `head` ships on every first load and may import this module, so it imports nothing past React's JSX
 * runtime and the inline-code class.
 */
export const NODE_NOT_FOUND_TITLE = 'This page doesn’t exist';

/*
 * Components.
 */

/** The sentence under that title, which names the `<workspace>/<name>` it was asked for. */
export function NodeNotFoundNote({address}: {address: string}) {
  return (
    <>
      There’s no page at <code className={INLINE_CODE_CLASS}>{address}</code>.
    </>
  );
}
