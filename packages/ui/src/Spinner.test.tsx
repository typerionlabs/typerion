import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Spinner} from '#/Spinner.tsx';

/*
 * Tests.
 */

test('a spinner’s animations are the design system’s own keyframes, named in its namespace', async () => {
  const screen = await render(<Spinner />);

  const names = getComputedStyle(screen.container.querySelector('svg') ?? document.body)
    .animationName.split(',')
    .map(name => name.trim());

  expect(names.length).toBeGreaterThan(0);
  for (const name of names) {
    expect(name).toMatch(/^ty-/);
    expect(findKeyframes(name)).toBe(true);
  }
});

/*
 * Helpers.
 */

/** Whether a stylesheet on the page defines keyframes `name`, at its top or inside a layer. */
function findKeyframes(name: string): boolean {
  return [...document.styleSheets].some(sheet => checkRules([...sheet.cssRules], name));
}

function checkRules(rules: readonly CSSRule[], name: string): boolean {
  return rules.some(rule => {
    if (rule instanceof CSSKeyframesRule) {
      return rule.name === name;
    }
    return rule instanceof CSSGroupingRule && checkRules([...rule.cssRules], name);
  });
}
