/*
 * Constants.
 */

/**
 * What a library address that holds nothing is called, in its bar, its heading and its tab. A route's
 * `head` ships on every first load and may import this module, so it imports nothing
 * past React's JSX runtime.
 */
export const NODE_NOT_FOUND_TITLE = 'No such node';

/*
 * Components.
 */

/** The sentence under that title, which names the `<workspace>/<name>` it was asked for. */
export function NodeNotFoundNote({address}: {address: string}) {
  return (
    <>
      Nothing lives at <code>{address}</code>. The home page lists every node.
    </>
  );
}
