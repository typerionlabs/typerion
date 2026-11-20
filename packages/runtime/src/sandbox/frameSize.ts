/**
 * The height a frame's content settled at, or none while the page hasn't given the frame its width, as
 * a busy browser does a moment after a frame loads. Content laid out at no width has no height worth
 * reporting, and the resize that brings the width reports it.
 */
export function readSettledHeight(page: Document): number | undefined {
  const root = page.documentElement;
  if (root.clientWidth === 0) {
    return undefined;
  }
  return Math.ceil(root.getBoundingClientRect().height);
}
