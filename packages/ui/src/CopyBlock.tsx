import {useState} from 'react';

import {Button} from '#/Button.tsx';
import {copyGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {copyBlock} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type CopyBlockProps = {
  text: string;
  label?: string;
  variant?: 'primary' | 'secondary';
};

/*
 * Constants.
 */

const COPY_FAILURE = 'Could not copy. Select the text and copy it.';

/*
 * Components.
 */

/** Selectable code or a prompt, with one announcement and reserved room for clipboard feedback. */
export function CopyBlock({text, label = 'Copy', variant = 'secondary'}: CopyBlockProps) {
  const classes = copyBlock();
  const [feedback, setFeedback] = useState('');
  const [isCopying, setIsCopying] = useState(false);
  return (
    <div className={classes.root}>
      <pre className={classes.text}>
        <code>{text}</code>
      </pre>
      <div className={classes.actions}>
        <Button variant={variant} isDisabled={isCopying} onPress={copy}>
          <Icon glyph={copyGlyph} /> {label}
        </Button>
        <div className={classes.feedback}>
          <span className={classes.reserve} aria-hidden="true">
            {COPY_FAILURE}
          </span>
          <span role="status">{feedback}</span>
        </div>
      </div>
    </div>
  );

  /** @sideEffect Writes the clipboard and reports its result. */
  async function copy(): Promise<void> {
    setFeedback('');
    setIsCopying(true);
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('Copied.');
    } catch {
      setFeedback(COPY_FAILURE);
    } finally {
      setIsCopying(false);
    }
  }
}
