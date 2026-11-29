import '#/index.css';
import {composeStories} from '@storybook/react-vite';
import type {composeStory} from '@storybook/react-vite';
import {checkControlFlips, CONTROL_VIEWPORT, findControlFlips} from '@typerionlabs/storybook/controls';
import type {ControlFlip} from '@typerionlabs/storybook/controls';
import axe from 'axe-core';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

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

test('control guard rejects discarded args even when generated IDs change', async () => {
  const screen = await render(<input id="first" aria-label="Value" defaultValue="4" />);
  const discardedControl: ControlFlip = {name: 'label', value: 'Changed', reason: undefined};
  await expect(
    checkControlFlips('ignored-args', [discardedControl], screen.container, () =>
      screen.rerender(<input id="next" aria-label="Value" defaultValue="4" />)
    )
  ).rejects.toThrow('ignored-args control "label" fails');
});

test('control guard observes native input values and restores the original value', async () => {
  const screen = await render(<input aria-label="Value" defaultValue="4" />);
  const input = screen.container.querySelector('input')!;
  await checkControlFlips(
    'native-value',
    [{name: 'value', value: '5', reason: undefined}],
    screen.container,
    async args => {
      input.value = typeof args.value === 'string' ? args.value : '4';
    }
  );
  expect(input.value).toBe('4');
});

for (const [path, storyModule] of Object.entries(STORY_MODULES)) {
  for (const [storyName, Story] of Object.entries<ComposedStory>(composeStories(storyModule))) {
    test(`${path} ${storyName} controls change the story`, async () => {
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
    });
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
