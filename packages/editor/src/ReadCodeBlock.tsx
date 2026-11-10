import type {ThemedToken} from '@shikijs/core';
import {useEffect, useRef, useState} from 'react';
import type {CSSProperties, ReactNode} from 'react';

import {escapeHtml} from '#/textTemplate.ts';
import type {ReadCodeLanguage} from '#/types/readCode.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Highlight = {
  readonly source: string;
  readonly language: ReadCodeLanguage;
} & (
  | {readonly tokens: ThemedToken[][]; readonly error?: never}
  | {readonly error: unknown; readonly tokens?: never}
);

type TokenStyle = CSSProperties & {'--read-code-color': string | undefined};

/*
 * Constants.
 */

/** Starts loading before the next code block enters the viewport. */
const NEAR_SCREEN_MARGIN = '400px';
const LANGUAGE_NAMES: Record<ReadCodeLanguage, string> = {
  ts: 'TypeScript',
  py: 'Python',
  r: 'R',
  sql: 'SQL',
  md: 'Markdown',
  data: 'CSV',
  html: 'HTML',
  css: 'CSS'
};

/*
 * Components.
 */

/** Plain source on the server and first paint, colored near the viewport without an editor. */
export function ReadCodeBlock({source, language}: {source: string; language: ReadCodeLanguage}) {
  const hostRef = useRef<HTMLPreElement>(null);
  const [highlight, setHighlight] = useState<Highlight>();
  const current = highlight?.source === source && highlight.language === language ? highlight : undefined;

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }
    const pending = new AbortController();
    const observer = new IntersectionObserver(
      entries => {
        if (!entries.some(entry => entry.isIntersecting)) {
          return;
        }
        observer.disconnect();
        void import('#/readCodeHighlight.ts')
          .then(module => module.highlightReadCode(source, language, pending.signal))
          .then(
            tokens => {
              if (!pending.signal.aborted && tokens !== undefined) {
                setHighlight({source, language, tokens});
              }
            },
            (error: unknown) => {
              if (!pending.signal.aborted) {
                setHighlight({source, language, error});
              }
            }
          );
      },
      {root: host.ownerDocument, rootMargin: NEAR_SCREEN_MARGIN}
    );
    observer.observe(host);
    return () => {
      pending.abort();
      observer.disconnect();
    };
  }, [source, language]);

  if (current !== undefined && 'error' in current) {
    throw current.error;
  }
  return (
    <pre
      ref={hostRef}
      className={surface}
      tabIndex={0}
      role="region"
      aria-label={`${LANGUAGE_NAMES[language]} source`}
    >
      {renderSource(source, current?.tokens)}
    </pre>
  );
}

/*
 * Styles.
 */

const surface = css({
  position: 'relative',
  overflowX: 'auto',
  minWidth: 'none',
  margin: 'none',
  padding: 'code',
  backgroundColor: 'code.bg',
  color: 'code.text',
  fontFamily: 'code',
  fontSize: 'code',
  isolation: 'isolate',
  fontVariantLigatures: 'none',
  lineHeight: 'code',
  '& code': {position: 'relative', zIndex: 'lifted', font: 'inherit'},
  whiteSpace: 'pre',
  _focusVisible: {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'focusRing.offset'
  }
});

const coloredToken = css({color: 'var(--read-code-color)'});

/*
 * Helpers.
 */

function renderSource(source: string, tokens: ThemedToken[][] | undefined): ReactNode {
  if (tokens !== undefined) {
    return <code>{renderTokens(source, tokens)}</code>;
  }
  if (!source.includes('\r')) {
    return <code>{source}</code>;
  }
  // Character references survive HTML parsing, which normalizes literal carriage returns.
  return <code dangerouslySetInnerHTML={{__html: escapeHtml(source).replaceAll('\r', '&#13;')}} />;
}

function renderTokens(source: string, lines: ThemedToken[][]): ReactNode {
  // Shiki omits line separators. Authored slices retain CRLF, final newlines and astral text.
  const rendered: ReactNode[] = [];
  let offset = 0;
  for (const line of lines) {
    for (const entry of line) {
      if (entry.content.length === 0) {
        continue;
      }
      if (entry.offset > offset) {
        rendered.push(source.slice(offset, entry.offset));
      }
      const end = entry.offset + entry.content.length;
      const style: TokenStyle = {'--read-code-color': entry.color};
      rendered.push(
        <span key={entry.offset} className={coloredToken} style={style}>
          {source.slice(entry.offset, end)}
        </span>
      );
      offset = end;
    }
  }
  if (offset < source.length) {
    rendered.push(source.slice(offset));
  }
  return rendered;
}
