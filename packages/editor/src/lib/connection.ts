/*
 * How fast the browser says its connection is, which decides whether a download no one has asked for
 * yet may start: only on a fast connection that isn't saving data.
 */

/*
 * Types.
 */

/**
 * `unknown` where the browser doesn't say, as Safari and Firefox don't, which spends nothing uninvited,
 * as `slow` does.
 */
export type ConnectionSpeed = 'fast' | 'slow' | 'unknown';

/*
 * Constants.
 */

/** The effective type the browser gives a connection it calls fast. */
const FAST_CONNECTION = '4g';

/*
 * Helpers.
 */

export function readConnectionSpeed(): ConnectionSpeed {
  const {connection} = navigator as Navigator & {
    readonly connection?: {readonly effectiveType?: string; readonly saveData?: boolean};
  };
  if (connection?.effectiveType === undefined) {
    return 'unknown';
  }
  return connection.saveData !== true && connection.effectiveType === FAST_CONNECTION ? 'fast' : 'slow';
}
