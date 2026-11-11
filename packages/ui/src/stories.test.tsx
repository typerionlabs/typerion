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
  axe.reset();
  await emulateReaderMode('light');
});

for (const [path, storyModule] of Object.entries(STORY_MODULES)) {
  for (const [storyName, Story] of Object.entries<ComposedStory>(composeStories(storyModule))) {
    for (const mode of READER_MODES) {
      test(`${path} ${storyName} is accessible in ${mode}`, async () => {
        await emulateReaderMode(mode);
        // A story's own axe config, as Storybook's a11y panel applies it.
        const a11yConfig = (Story.parameters.a11y as {config?: axe.Spec} | undefined)?.config;
        if (a11yConfig !== undefined) {
          axe.configure(a11yConfig);
        }
        const screen = await render(<Story />);
        await Story.play?.({canvasElement: screen.container});

        const results = await axe.run(document.body, PAGE_CHECKS_OFF);

        expect(
          results.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}))
        ).toEqual([]);
        if (mode === 'forced colors') {
          expect(findUnreadableButtons()).toEqual([]);
        }
      });
    }
  }
}

/*
 * Helpers.
 */

/**
 * The words of each button whose label forced colors can't show: drawn in the canvas's color over the
 * canvas-colored plate the browser puts behind text, or, with the browser's adjusting turned off, in
 * its own background's color. Axe reads neither.
 */
function findUnreadableButtons(): string[] {
  const canvas = readSystemColor('Canvas');
  return [...document.querySelectorAll('button, [role="button"]')]
    .filter(button => button.textContent.trim() !== '')
    .filter(button => {
      const style = getComputedStyle(button);
      const behind = style.forcedColorAdjust === 'none' ? style.backgroundColor : canvas;
      return style.color === behind;
    })
    .map(button => button.textContent.trim());
}

/** What a system color resolves to on this page now. */
function readSystemColor(color: string): string {
  const probe = document.createElement('span');
  probe.style.color = color;
  document.body.append(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  return resolved;
}
