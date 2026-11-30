/*
 * Constants.
 */

// Structural anchors must keep their meaning on every host and in every notebook mode.
const RESERVED_HEADING =
  /^(?:cell-|cites-|(?:.*-)?(?:source|note)-\d|.*-note-ref-|main-content$|notebooks-sidebar$|settings$|page-|typerion-|react-aria|_r_)/u;

/*
 * Helpers.
 */

/** GitHub-like slugs preserve Unicode letters and marks, but never structural anchor namespaces. */
export function computeHeadingSlug(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\-\s]/gu, '')
    .replace(/\s/gu, '-');
  if (slug === '') {
    return 'heading';
  }
  return RESERVED_HEADING.test(slug) ? `heading-${slug}` : slug;
}

/**
 * Claims slugs in document order, including suffixes that an earlier heading authored literally.
 * @sideEffect Reserves ids in `used`.
 */
export function allocateHeadingIds(slugs: readonly string[], used = new Set<string>()): readonly string[] {
  return slugs.map(slug => {
    // A collision loop keeps authored suffixes and generated suffixes in the same namespace.
    for (let suffix = 0; ; suffix += 1) {
      const id = suffix === 0 ? slug : `${slug}-${suffix}`;
      if (!used.has(id)) {
        used.add(id);
        return id;
      }
    }
  });
}
