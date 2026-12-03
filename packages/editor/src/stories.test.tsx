import '#/index.css';
import {composeStories} from '@storybook/react-vite';
import type {composeStory} from '@storybook/react-vite';
import {checkControlFlips, CONTROL_VIEWPORT, findControlFlips} from '@typerionlabs/storybook/controls';
import axe from 'axe-core';
import {userEvent} from 'storybook/test';
import {afterEach, beforeEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page} from 'vitest/browser';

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
  'dark with more contrast': [
    {name: 'prefers-color-scheme', value: 'dark'},
    {name: 'prefers-contrast', value: 'more'}
  ],
  'forced colors': [{name: 'forced-colors', value: 'active'}]
} as const;

/** A story's first check loads the checker, which outlasts Vitest's default timeout. */
const STORY_TIMEOUT_MS = 60_000;

/*
 * Tests.
 */

beforeEach(async () => {
  await userEvent.hover(document.body);
  await cdp().send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 0, y: 0});
  await expect.poll(() => document.querySelector('[role="tooltip"]')).toBeNull();
});

afterEach(async () => {
  await emulateMedia(READER_MODES.light);
});

for (const [path, storyModule] of Object.entries(STORY_MODULES)) {
  for (const [storyName, Story] of Object.entries<ComposedStory>(composeStories(storyModule))) {
    test(
      `${path} ${storyName} controls change the story`,
      async () => {
        const flips = findControlFlips(Story);
        if (flips.length === 0) {
          return;
        }
        const viewport = {width: window.innerWidth, height: window.innerHeight};
        await page.viewport(CONTROL_VIEWPORT.width, CONTROL_VIEWPORT.height);
        try {
          const screen = await render(<Story />);
          await Story.play?.({canvasElement: screen.container});
          await checkControlFlips(Story.id, flips, screen.container, args =>
            screen.rerender(<Story {...args} />)
          );
        } finally {
          await page.viewport(viewport.width, viewport.height);
        }
      },
      STORY_TIMEOUT_MS
    );
    for (const [mode, features] of Object.entries(READER_MODES)) {
      test(
        `${path} ${storyName} has no axe violations in ${mode}`,
        async () => {
          await emulateMedia(features);
          const screen = await render(<Story />);
          await Story.play?.({canvasElement: screen.container});
          await expect.poll(() => document.querySelector('[role="tooltip"][data-exiting]')).toBeNull();
          await expect.element(page.getByRole('log').getByRole('img')).not.toBeInTheDocument();

          const results = await axe.run(document.body);

          expect(results.violations).toEqual([]);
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
