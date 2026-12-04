import {useIsHydrated} from '@typerionlabs/ui';
import {useId, useRef, useState} from 'react';
import type {RefObject} from 'react';

import {HERO_PLACEHOLDERS} from '#/heroPlaceholders.ts';
import {pageHeading} from '#/PageHeading.tsx';
import {css, cx} from '#styled-system/css/index.js';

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
    <header className={pageHeading.column}>
      <h1 className={pageHeading.title}>
        <HeroField
          value={title}
          label="Title"
          placeholder={HERO_PLACEHOLDERS.title}
          maxLength={MAX_TITLE_LENGTH}
          onChange={onTitleChange}
          fieldRef={titleRef}
        />
      </h1>
      <p className={pageHeading.lede} data-width="full" data-lines="fields">
        <HeroField
          value={summary}
          label="Description"
          placeholder={HERO_PLACEHOLDERS.summary}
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

  const change = (next: string): void => {
    setText(next);
    onChange(next);
  };

  return (
    <>
      <span className={heroSizer}>
        <span aria-hidden="true" className={cx(pageHeading.line, heroMeasure)}>
          {text === '' ? placeholder : text}
        </span>
        <textarea
          ref={field => {
            box.current = field;
            if (fieldRef !== undefined) {
              fieldRef.current = field;
            }
          }}
          className={cx(pageHeading.line, heroField)}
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
      </span>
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

/** Reads as the line it edits: the line's font and color, with no border until hovered or focused. */
const heroField = css({
  gridArea: '1 / 1',
  minWidth: 'none',
  font: 'inherit',
  lineHeight: 'inherit',
  color: 'inherit',
  background: 'none',
  borderRadius: 'control',
  resize: 'none',
  overflow: 'hidden',
  _placeholder: {color: 'text.muted'},
  _hover: {borderColor: 'border'},
  _focusVisible: {outlineWidth: 'focusRing', outlineStyle: 'solid', outlineColor: 'focusRing'}
});

// Intrinsic text sizing keeps fractional line heights through font loading and server rendering.
const heroSizer = css({display: 'grid'});
const heroMeasure = css({gridArea: '1 / 1', visibility: 'hidden', whiteSpace: 'pre-wrap'});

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
