import {useIsHydrated} from '@typerionlabs/ui';
import {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {RefObject} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const MAX_TITLE_LENGTH = 120;

const MAX_SUMMARY_LENGTH = 280;

/** How near its limit a field's text comes before the field says how much is left. */
const COUNT_SHOWN_WITHIN = 40;

/** Any line break, as a paste from another app may carry. */
const LINE_BREAK = /\r\n|\r|\n/g;

/** Text a reader can't see: spaces, and characters that only shape the text around them. */
const INVISIBLE_TEXT = /^[\s\p{Z}\p{Cf}\p{Cc}]*$/u;

const SEGMENTER = new Intl.Segmenter();

/*
 * Components.
 */

/** The notebook's title and description, each edited in place in its own type. */
export function NotebookHero({
  title,
  summary,
  onTitleChange,
  onSummaryChange,
  titleRef
}: {
  readonly title: string;
  readonly summary: string;
  readonly onTitleChange: (title: string) => void;
  readonly onSummaryChange: (summary: string) => void;
  readonly titleRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  return (
    <header className={hero}>
      <h1 className={titleLine}>
        <HeroField
          value={title}
          label="Title"
          placeholder="Untitled"
          maxLength={MAX_TITLE_LENGTH}
          onChange={onTitleChange}
          fieldRef={titleRef}
        />
      </h1>
      <p className={summaryLine}>
        <HeroField
          value={summary}
          label="Description"
          placeholder="Add a description"
          maxLength={MAX_SUMMARY_LENGTH}
          onChange={onSummaryChange}
        />
      </p>
    </header>
  );
}

/**
 * A line of the hero, which grows to fit as the text it stands for wraps, and holds no line break, so a
 * pasted one becomes a space. Each change is kept as it's typed, so a page that goes away keeps it. Enter
 * leaves the field, and Escape puts back what it held when it was entered. Near its limit it says how
 * much is left, counting characters as a reader sees them.
 */
function HeroField({
  value,
  label,
  placeholder,
  maxLength,
  onChange,
  fieldRef
}: {
  value: string;
  label: string;
  placeholder: string;
  maxLength: number;
  onChange: (value: string) => void;
  fieldRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const isHydrated = useIsHydrated();
  const [text, setText] = useState(value);
  // A value set from outside the field, as a newer saved version's, replaces what it shows.
  const [heldValue, setHeldValue] = useState(value);
  if (value !== heldValue) {
    setHeldValue(value);
    setText(value);
  }
  const box = useRef<HTMLTextAreaElement>(null);
  const countId = useId();
  const isCancelled = useRef(false);
  const atFocus = useRef(value);
  const length = countCharacters(text);
  const isNearLimit = length >= maxLength - COUNT_SHOWN_WITHIN;

  useLayoutEffect(() => {
    if (box.current !== null) {
      fitHeight(box.current);
    }
  }, [text]);

  useEffect(() => {
    const field = box.current;
    if (field === null) {
      return undefined;
    }
    const pending: {width: number; frame: number | undefined; isCurrent: boolean} = {
      width: field.clientWidth,
      isCurrent: true,
      frame: undefined
    };
    const refit = (): void => {
      if (!pending.isCurrent) {
        return;
      }
      if (pending.frame !== undefined) {
        cancelAnimationFrame(pending.frame);
      }
      pending.frame = requestAnimationFrame(() => {
        pending.frame = undefined;
        fitHeight(field);
      });
    };
    const observer = new ResizeObserver(() => {
      if (field.clientWidth !== pending.width) {
        pending.width = field.clientWidth;
        refit();
      }
    });
    observer.observe(field);
    document.fonts.addEventListener('loadingdone', refit);
    void document.fonts.ready.then(refit);
    return () => {
      pending.isCurrent = false;
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', refit);
      if (pending.frame !== undefined) {
        cancelAnimationFrame(pending.frame);
      }
    };
  }, []);

  const change = (next: string): void => {
    setText(next);
    onChange(next);
  };

  return (
    <>
      <textarea
        ref={field => {
          box.current = field;
          if (fieldRef !== undefined) {
            fieldRef.current = field;
          }
        }}
        className={heroField}
        aria-label={label}
        aria-describedby={isNearLimit ? countId : undefined}
        placeholder={placeholder}
        rows={1}
        spellCheck
        readOnly={!isHydrated}
        value={text}
        onFocus={() => {
          atFocus.current = text;
          isCancelled.current = false;
        }}
        onChange={event => {
          change(keepWithin(event.target.value.replace(LINE_BREAK, ' '), text, maxLength));
        }}
        onBlur={() => {
          if (isCancelled.current) {
            isCancelled.current = false;
            return;
          }
          const collapsed = text.replaceAll(/\s+/g, ' ').trim();
          // Text a reader couldn't see, such as zero-width spaces alone, is kept as none.
          const kept = INVISIBLE_TEXT.test(collapsed) ? '' : collapsed;
          if (kept !== text) {
            change(kept);
          }
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            isCancelled.current = true;
            change(atFocus.current);
            requestAnimationFrame(() => box.current?.blur());
          }
        }}
      />
      {isNearLimit && (
        <span id={countId} className={count}>
          {length}/{maxLength}
        </span>
      )}
    </>
  );
}

/*
 * Styles.
 */

const hero = css({display: 'flex', flexDirection: 'column', gap: 'hero.gap'});

const titleLine = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});

const summaryLine = css({fontSize: 'notice', color: 'text.muted'});

/** Reads as the line it edits: the line's font and color, with no border until hovered or focused. */
const heroField = css({
  display: 'block',
  boxSizing: 'border-box',
  width: 'fill',
  marginInline: '-hero.inline',
  paddingBlock: 'hero.block',
  paddingInline: 'hero.inline',
  font: 'inherit',
  lineHeight: 'inherit',
  color: 'inherit',
  background: 'none',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'transparent',
  borderRadius: 'control',
  resize: 'none',
  overflow: 'hidden',
  _placeholder: {color: 'text.muted'},
  _hover: {borderColor: 'border'},
  _focusVisible: {outlineWidth: 'focusRing', outlineStyle: 'solid', outlineColor: 'focusRing'}
});

const count = css({display: 'block', fontSize: 'caption', textAlign: 'end', color: 'text.muted'});

/*
 * Helpers.
 */

function countCharacters(text: string): number {
  return [...SEGMENTER.segment(text)].length;
}

function keepWithin(typed: string, previous: string, maxLength: number): string {
  if (countCharacters(typed) <= maxLength) {
    return typed;
  }
  const prefix = computeSharedEdge(previous, typed, 'start');
  const suffix = computeSharedEdge(previous.slice(prefix), typed.slice(prefix), 'end');
  const kept = previous.slice(0, prefix) + previous.slice(previous.length - suffix);
  const room = maxLength - countCharacters(kept);
  if (room <= 0) {
    return countCharacters(typed) <= countCharacters(previous) ? typed : previous;
  }
  const inserted = typed.slice(prefix, typed.length - suffix);
  const fitting = [...SEGMENTER.segment(inserted)]
    .slice(0, room)
    .map(part => part.segment)
    .join('');
  return typed.slice(0, prefix) + fitting + typed.slice(typed.length - suffix);
}

function computeSharedEdge(one: string, other: string, edge: 'start' | 'end'): number {
  const limit = Math.min(one.length, other.length);
  return (
    Array.from({length: limit}, (_, at) => at).find(at => {
      if (edge === 'end') {
        return one[one.length - 1 - at] !== other[other.length - 1 - at];
      }
      return one[at] !== other[at];
    }) ?? limit
  );
}

/**
 * Sets the field as tall as its text, with its border, as the line it stands for is.
 * @sideEffect Writes `field`'s height.
 */
function fitHeight(field: HTMLTextAreaElement): void {
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
}
