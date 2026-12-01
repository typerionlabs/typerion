import {Wordmark} from '#/Wordmark.tsx';
import {taggedWordmark} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

/**
 * The brand lockup with a short tag after it, naming a site within the brand, such as `.ai`. A link
 * around it takes its name from both, as a reader sees them.
 */
export function TaggedWordmark({tag}: {tag: string}) {
  const classes = taggedWordmark();
  return (
    <span className={classes.root}>
      <Wordmark />
      <span className={classes.tag}>{tag}</span>
    </span>
  );
}
