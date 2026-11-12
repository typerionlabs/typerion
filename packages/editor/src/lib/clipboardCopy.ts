import {useEffect, useState} from 'react';

/*
 * Constants.
 */

/** How long a copy says it's done. */
const COPIED_MS = 2000;

/*
 * Helpers.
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
    const timer = setTimeout(() => setIsCopied(false), COPIED_MS);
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
