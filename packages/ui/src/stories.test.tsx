import '#/index.css';
import {composeStories} from '@storybook/react-vite';
import type {composeStory} from '@storybook/react-vite';
import axe from 'axe-core';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {emulateReaderMode, READER_MODES} from '#/media.fixture.ts';

/*
 * Types.
 */

type StoryModule = Parameters<typeof composeStories>[0];

type ComposedStory = ReturnType<typeof composeStory>;

/*
 * Constants.
 */

const STORY_MODULES = import.meta.glob<StoryModule>('./*.stories.tsx', {eager: true});

/** A story is a component, not a page, so it has no landmarks to put its content in. */
const PAGE_CHECKS_OFF: axe.RunOptions = {rules: {region: {enabled: false}}};

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
});

for (const [path, storyModule] of Object.entries(STORY_MODULES)) {
  for (const [storyName, Story] of Object.entries<ComposedStory>(composeStories(storyModule))) {
    for (const mode of READER_MODES) {
      test(`${path} ${storyName} has no axe violations in ${mode}`, async () => {
        await emulateReaderMode(mode);
        const screen = await render(<Story />);
        await Story.play?.({canvasElement: screen.container});

        const results = await axe.run(document.body, PAGE_CHECKS_OFF);

        expect(
          results.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}))
        ).toEqual([]);
      });
    }
  }
}
