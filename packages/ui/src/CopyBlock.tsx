import {useEffect, useState} from 'react';
import type {ReactNode} from 'react';

import {copyGlyph} from '#/deferredGlyphs.tsx';
import {COPY_CONFIRMATION_MS} from '#/feedback.ts';
import {checkGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {NewTabLink} from '#/NewTabLink.tsx';
import {Tooltip} from '#/Tooltip.tsx';
import {css} from '#styled-system/css/index.js';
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
  return (
    <CopySurface text={text} label={label}>
      <pre className={copyBlock().text}>
        <code>{text}</code>
      </pre>
    </CopySurface>
  );
}

/**
 * A linked address with the same clipboard feedback and inset control as a prompt. It shows no new-tab
 * arrow: an address on its own line reads as a link, and the copy icon beside it would crowd a second glyph.
 */
export function CopyLinkBlock({url, label = 'Copy'}: {url: string; label?: string}) {
  return (
    <CopySurface text={url} label={label}>
      <div className={copyBlock().text}>
        <span className={address} title={url}>
          <NewTabLink href={url} aria-label={url} arrow="hidden">
            {url.replace(/^https?:\/\//, '')}
          </NewTabLink>
        </span>
      </div>
    </CopySurface>
  );
}

function CopySurface({text, label, children}: {text: string; label: string; children: ReactNode}) {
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
        {children}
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

/*
 * Styles.
 */

const address = css({
  display: 'block',
  minWidth: 'none',
  width: 'fill',
  '& > a': {
    display: 'block',
    overflowWrap: 'anywhere',
    whiteSpace: 'normal',
    _pointerCoarse: {
      boxSizing: 'border-box',
      minHeight: 'touchTarget',
      paddingBlock: 'calc((token(sizes.touchTarget) - 1lh) / 2)'
    }
  }
});
