import type axe from 'axe-core';

/**
 * Axe's config for a multi-select's option list, as Storybook's `a11y.config` takes it. The list
 * scrolls but takes no focus of its own: keyboard users reach and scroll every row from the search
 * field, whose virtual focus moves through the rows, so the region is not out of a keyboard's reach.
 * `scrollable-region-focusable` keeps its own selector, less that list alone.
 */
export const OPTION_LIST_AXE_CONFIG: axe.Spec = {
  rules: [{id: 'scrollable-region-focusable', selector: '*:not(select, textarea, .ty-multi-select__list)'}]
};
