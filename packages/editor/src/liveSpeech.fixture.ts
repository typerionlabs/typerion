/*
 * What a screen reader would speak from a page's live regions, in order: each change of a region's
 * text that assistive tech can read, the way a polite region reports it.
 */

import {vi} from 'vitest';

/*
 * Types.
 */

export type LiveSpeech = {
  /** Every utterance so far, in order. */
  readonly read: () => readonly string[];
  readonly stop: () => void;
};

/*
 * Constants.
 */

const LIVE_REGION = '[role="status"], [role="alert"], [role="log"], [aria-live]';

/** Covers deferred polite announcements without making their latency a functional-test budget. */
const SPEECH_OBSERVATION_MS = 1_500;

/*
 * Helpers.
 */

/**
 * Records what the page's live regions would speak from now on. A screen reader hears only changes, so
 * a region's first text, at the start or as it appears, is not spoken.
 * @sideEffect Observes the document until `stop`.
 */
export function recordLiveSpeech(root: Element = document.body): LiveSpeech {
  const spoken: string[] = [];
  const lastByRegion = new Map<Element, string>();
  for (const region of root.querySelectorAll(LIVE_REGION)) {
    lastByRegion.set(region, readSpokenText(region));
  }
  const observer = new MutationObserver(records => {
    for (const region of root.querySelectorAll(LIVE_REGION)) {
      const text = readSpokenText(region);
      const last = lastByRegion.get(region);
      lastByRegion.set(region, text);
      const changed = readAddedText(last ?? '', text);
      const added =
        changed === '' && region.getAttribute('role') === 'log'
          ? readRepeatedLogSpeech(region, records)
          : changed;
      if (added !== '' && checkHasSpeechMutation(region, records) && checkSpeaks(region, last)) {
        spoken.push(added);
      }
    }
  });
  observer.observe(root, {subtree: true, childList: true, characterData: true, attributes: true});
  return {read: () => spoken, stop: () => observer.disconnect()};
}

/** @sideEffect Advances deferred announcement timers while speech is observed. */
export async function observeDeferredSpeech(): Promise<void> {
  await vi.advanceTimersByTimeAsync(SPEECH_OBSERVATION_MS);
}

/** Removing an expired message changes a log's text without producing a new utterance. */
function checkHasSpeechMutation(region: Element, records: readonly MutationRecord[]): boolean {
  return records.some(record => {
    if (record.type === 'childList' && record.addedNodes.length === 0) {
      return false;
    }
    return region.contains(record.target) || [...record.addedNodes].some(node => node.contains(region));
  });
}

/**
 * What `text` adds to `last`, as a polite region speaks only what was added. A region that keeps
 * earlier messages and appends one, as React Aria's announcer does, speaks the new one, and one that
 * lets an old message go says nothing.
 */
function readAddedText(last: string, text: string): string {
  for (let kept = text.length; kept > 0; kept -= 1) {
    if (last.endsWith(text.slice(0, kept))) {
      return text.slice(kept);
    }
  }
  return text;
}

/** An expiring log entry can be replaced by the same words before mutation observers run. */
function readRepeatedLogSpeech(region: Element, records: readonly MutationRecord[]): string {
  const words: string[] = [];
  for (const record of records) {
    if (record.type !== 'childList' || record.target !== region) {
      continue;
    }
    for (const node of record.addedNodes) {
      if (region.contains(node)) {
        words.push(readSpokenText(node));
      }
    }
  }
  return words.join('');
}

/**
 * Whether a change of `region` is spoken. A screen reader hears a region's changes, not the text it
 * appears with, except an alert's. A region turned off, or inside another region, says nothing itself.
 */
function checkSpeaks(region: Element, last: string | undefined): boolean {
  if (readLiveness(region) === 'off') {
    return false;
  }
  return last !== undefined || region.getAttribute('role') === 'alert';
}

/** A region nested in another speaks through the outer one, so only outermost regions count. */
function readLiveness(region: Element): 'off' | 'on' {
  if (region.getAttribute('aria-live') === 'off') {
    return 'off';
  }
  const outer = region.parentElement?.closest(LIVE_REGION);
  return outer === null || outer === undefined ? 'on' : 'off';
}

/** The text of `node` a screen reader reaches: none of what `aria-hidden` or `display: none` hides. */
function readSpokenText(node: Node): string {
  if (node instanceof Element) {
    if (node.getAttribute('aria-hidden') === 'true' || getComputedStyle(node).display === 'none') {
      return '';
    }
    return [...node.childNodes].map(readSpokenText).join('').trim();
  }
  return node.textContent ?? '';
}
