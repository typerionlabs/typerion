import styles from 'katex/dist/katex.min.css?inline';

/** React hoists and deduplicates the stylesheet even when several prepared cells contain math. */
export function MathStyles() {
  return (
    <style href="typerion-math" precedence="default">
      {styles}
    </style>
  );
}
