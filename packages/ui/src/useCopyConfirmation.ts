import {useEffect, useState} from 'react';

import {COPY_CONFIRMATION_MS} from '#/feedback.ts';

/*
 * Constants.
 */

export const LINK_COPIED = 'Link copied';

/*
 * Hooks.
 */

/** A copy's glyph and polite announcement share one lifetime, including repeated copies. */
export function useCopyConfirmation() {
  const [feedback, setFeedback] = useState({message: '', isCopied: false, count: 0});
  useEffect(() => {
    if (feedback.message === '') {
      return undefined;
    }
    const timer = window.setTimeout(
      () => setFeedback(current => ({...current, message: '', isCopied: false})),
      COPY_CONFIRMATION_MS
    );
    return () => window.clearTimeout(timer);
  }, [feedback]);
  return {
    isCopied: feedback.isCopied,
    message: feedback.message,
    announcement:
      feedback.message !== '' && feedback.count % 2 === 0 ? `${feedback.message}\u00a0` : feedback.message,
    show: (message: string, outcome: 'copied' | 'failed') =>
      setFeedback(current => ({message, isCopied: outcome === 'copied', count: current.count + 1})),
    clear: () => setFeedback(current => ({...current, message: '', isCopied: false}))
  };
}
