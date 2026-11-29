import {useEffect, useState} from 'react';

import {COPY_CONFIRMATION_MS} from '#/copyFeedback.ts';
import {copyGlyph} from '#/deferredGlyphs.tsx';
import {checkGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Tooltip} from '#/Tooltip.tsx';
import {copyBlock} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type CopyBlockProps = {
  text: string;
  label?: string;
};

/*
 * Constants.
 */

const COPY_FAILURE = 'Could not copy. Select the text and copy it.';

/*
 * Components.
 */

/** Selectable code or a prompt, with a check mark and one announcement per copy. */
export function CopyBlock({text, label = 'Copy'}: CopyBlockProps) {
  const classes = copyBlock();
  const [feedback, setFeedback] = useState({text: '', count: 0});
  const [isCopying, setIsCopying] = useState(false);
  const isCopied = feedback.text === 'Copied.';
  useEffect(() => {
    if (feedback.text !== 'Copied.') {
      return undefined;
    }
    const timer = setTimeout(() => setFeedback(current => ({...current, text: ''})), COPY_CONFIRMATION_MS);
    return () => clearTimeout(timer);
  }, [feedback]);
  return (
    <div className={classes.root}>
      <div className={classes.block}>
        <pre className={classes.text}>
          <code>{text}</code>
        </pre>
        <div className={classes.actions}>
          <Tooltip label={isCopied ? 'Copied' : label}>
            <IconButton
              glyph={isCopied ? checkGlyph : copyGlyph}
              label={label}
              variant="quiet"
              tooltip="none"
              isDisabled={isCopying}
              onPress={copy}
            />
          </Tooltip>
        </div>
      </div>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={feedback.text === COPY_FAILURE ? classes.feedback : classes.announcement}
      >
        <span key={feedback.count}>{feedback.text}</span>
      </div>
    </div>
  );

  /** @sideEffect Writes the clipboard and reports its result. */
  async function copy(): Promise<void> {
    setFeedback(current => ({...current, text: ''}));
    setIsCopying(true);
    try {
      await navigator.clipboard.writeText(text);
      setFeedback(current => ({text: 'Copied.', count: current.count + 1}));
    } catch {
      setFeedback(current => ({text: COPY_FAILURE, count: current.count + 1}));
    } finally {
      setIsCopying(false);
    }
  }
}
