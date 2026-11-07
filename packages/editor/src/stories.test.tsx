import '#/index.css';
import {composeStories} from '@storybook/react-vite';
import type {composeStory} from '@storybook/react-vite';
import {THEME_SCRIPT} from '@typerionlabs/ui';
import axe from 'axe-core';
import {afterEach, beforeAll, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp} from 'vitest/browser';

/*
 * Types.
 */

type StoryModule = Parameters<typeof composeStories>[0];

type ComposedStory = ReturnType<typeof composeStory>;

/*
 * Constants.
 */

const STORY_MODULES = import.meta.glob<StoryModule>('./*.stories.tsx', {eager: true});

/** The ways a reader's system asks a page to look, as the media features it sets. */
const READER_MODES = {
  light: [{name: 'prefers-color-scheme', value: 'light'}],
  dark: [{name: 'prefers-color-scheme', value: 'dark'}],
  'more contrast': [{name: 'prefers-contrast', value: 'more'}],
  'forced colors': [{name: 'forced-colors', value: 'active'}]
} as const;

/** A story's first check loads the checker, which outlasts Vitest's default timeout. */
const STORY_TIMEOUT_MS = 60_000;

/*
 * Tests.
 */

beforeAll(() => {
  const script = document.createElement('script');
  script.textContent = THEME_SCRIPT;
  document.head.append(script);
});

afterEach(async () => {
  await emulateMedia(READER_MODES.light);
});

for (const [path, storyModule] of Object.entries(STORY_MODULES)) {
  for (const [storyName, Story] of Object.entries<ComposedStory>(composeStories(storyModule))) {
    for (const [mode, features] of Object.entries(READER_MODES)) {
      test(
        `${path} ${storyName} has no axe violations in ${mode}`,
        async () => {
          await emulateMedia(features);
          const screen = await render(<Story />);
          await Story.play?.({canvasElement: screen.container});

          const results = await axe.run(document.body);

          expect(
            results.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}))
          ).toEqual([]);
        },
        STORY_TIMEOUT_MS
      );
    }
  }
}

/*
 * Helpers.
 */

/** @sideEffect Emulates media features for the page under test. */
async function emulateMedia(
  features: readonly {readonly name: string; readonly value: string}[]
): Promise<void> {
  await cdp().send('Emulation.setEmulatedMedia', {features: [...features]});
}
