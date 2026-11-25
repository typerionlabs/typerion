import {COPY_CONFIRMATION_MS} from '@typerionlabs/ui';
import {useEffect, useState} from 'react';

/*
 * Hooks.
 */

/**
 * Copies `text` to the clipboard, and says for a moment that it did. A refused clipboard leaves the
 * control as it was, as the original did.
 * @sideEffect Writes the clipboard and holds a timer while it says it copied.
 */
export function useClipboardCopy(text: string): {readonly isCopied: boolean; readonly copy: () => void} {
  const [isCopied, setIsCopied] = useState(false);
  useEffect(() => {
    if (!isCopied) {
      return undefined;
    }
    const timer = setTimeout(() => setIsCopied(false), COPY_CONFIRMATION_MS);
    return () => clearTimeout(timer);
  }, [isCopied]);
  const copy = () => {
    navigator.clipboard.writeText(text).then(
      () => setIsCopied(true),
      () => setIsCopied(false)
    );
  };
  return {isCopied, copy};
}
