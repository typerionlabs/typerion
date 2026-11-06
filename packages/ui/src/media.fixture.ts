import {cdp} from 'vitest/browser';

/*
 * Types.
 */

/** A way a reader's system asks a page to look, which every component must stay usable in. */
export type ReaderMode = 'light' | 'dark' | 'more contrast' | 'dark with more contrast' | 'forced colors';

/*
 * Constants.
 */

export const READER_MODES: readonly ReaderMode[] = [
  'light',
  'dark',
  'more contrast',
  'dark with more contrast',
  'forced colors'
];

const MEDIA_FEATURES: Readonly<Record<ReaderMode, {name: string; value: string}[]>> = {
  light: [{name: 'prefers-color-scheme', value: 'light'}],
  dark: [{name: 'prefers-color-scheme', value: 'dark'}],
  'more contrast': [{name: 'prefers-contrast', value: 'more'}],
  'dark with more contrast': [
    {name: 'prefers-color-scheme', value: 'dark'},
    {name: 'prefers-contrast', value: 'more'}
  ],
  'forced colors': [{name: 'forced-colors', value: 'active'}]
};

/*
 * Helpers.
 */

/**
 * Makes the page match the media queries a system in `mode` sets, and nothing else.
 * @sideEffect Emulates media features for the page under test.
 */
export async function emulateReaderMode(mode: ReaderMode): Promise<void> {
  await cdp().send('Emulation.setEmulatedMedia', {features: MEDIA_FEATURES[mode]});
}
