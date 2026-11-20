import stylesheet from 'katex/dist/katex.min.css?url';

/**
 * A same-origin file, not inline text, so 30 KB of styles never push the head's script preloads past a
 * server's first chunk. React hoists it once however many prepared cells contain math, and holds their
 * reveal until it applies.
 */
export function MathStyles() {
  return <link rel="stylesheet" href={stylesheet} precedence="default" />;
}
