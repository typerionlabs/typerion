import {describe, expect, test} from 'vite-plus/test';

import {computeInkProperty, VIEW_CSS} from '#/sandbox/views.ts';
import {INK_COLORS, INK_NAMES, MORE_CONTRAST_INK_COLORS} from '#/theme.ts';

/*
 * Constants.
 */

const FORCED = '(forced-colors: active)';

const FORCED_DARK = '(forced-colors: active) and (prefers-color-scheme: dark)';

const MORE_CONTRAST = '(prefers-contrast: more)';

/*
 * Tests.
 */

describe('VIEW_CSS under more contrast', () => {
  test('gives each ink its more-contrast pair, before forced colors so a forced palette keeps its own', () => {
    for (const name of INK_NAMES) {
      const {light, dark} = MORE_CONTRAST_INK_COLORS[name];
      expect(readRule(MORE_CONTRAST, ':root').getPropertyValue(computeInkProperty(name))).toBe(
        `light-dark(${light}, ${dark})`
      );
    }
    expect(VIEW_CSS.indexOf(MORE_CONTRAST)).toBeLessThan(VIEW_CSS.indexOf(FORCED));
  });
});

describe('VIEW_CSS under forced colors', () => {
  test("puts the drawing on the reader's own background", () => {
    expect(readRule(FORCED, ':root').getPropertyValue('--paper')).toBe('Canvas');
  });

  test("gives grey the system's neutral, as an axis or a grid takes", () => {
    expect(readRule(FORCED, ':root').getPropertyValue(computeInkProperty('grey'))).toBe('GrayText');
    expect(readRule(FORCED_DARK, ':root').getPropertyValue(computeInkProperty('grey'))).toBe('GrayText');
  });

  test("keeps each hue's ink, the set for the forced palette's lightness", () => {
    for (const name of INK_NAMES.filter(ink => ink !== 'grey')) {
      expect(readRule(FORCED, ':root').getPropertyValue(computeInkProperty(name))).toBe(
        INK_COLORS[name].light
      );
      expect(readRule(FORCED_DARK, ':root').getPropertyValue(computeInkProperty(name))).toBe(
        INK_COLORS[name].dark
      );
    }
  });

  // A browser with no forced colors, such as Safari, drops the property it has no use for.
  test.runIf(CSS.supports('forced-color-adjust', 'none'))(
    "keeps the browser from repainting a drawn mark in the text's color, and lets inked words follow it",
    () => {
      const rule = readRule(FORCED, ':where(svg [data-ink], svg[data-ink])');
      expect(rule.getPropertyValue('forced-color-adjust')).toBe('none');
    }
  );
});

/*
 * Helpers.
 */

/** The declarations of `selector` inside the media rule for `condition`, as the browser parsed them. */
function readRule(condition: string, selector: string): CSSStyleDeclaration {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(VIEW_CSS);
  const media = [...sheet.cssRules].find(
    (rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText === condition
  );
  const style = [...(media?.cssRules ?? [])].find(
    (rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.selectorText === selector
  );
  if (style === undefined) {
    throw new Error(`The view's stylesheet has no ${selector} under ${condition}.`);
  }
  return style.style;
}
