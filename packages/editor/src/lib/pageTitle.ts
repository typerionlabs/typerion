/*
 * Constants.
 */

const SITE_NAME = 'Typerion';

const UNTITLED = 'Untitled';

/** The marks that start and end an isolate, which keep a title's own direction to itself. */
const FIRST_STRONG_ISOLATE = '⁨';
const POP_DIRECTIONAL_ISOLATE = '⁩';

/** The characters that set a direction for the text after them: embeddings, overrides and isolates. */
const DIRECTION_CONTROLS = /[‪-‮⁦-⁩]/;

/*
 * Helpers.
 */

/**
 * A page's title in the browser's tab and history: the page's own title, then the site's. The site's own
 * page is just its name. A title that turns its text around is set apart, so the site's name after it
 * still reads as the site's. A route's `head` ships on every first load and may import this module, so it
 * imports nothing.
 */
export function computePageTitle(title: string): string {
  const shown = title.trim() === '' ? UNTITLED : title.trim();
  if (shown === SITE_NAME) {
    return SITE_NAME;
  }
  const isolated = DIRECTION_CONTROLS.test(shown)
    ? `${FIRST_STRONG_ISOLATE}${shown}${POP_DIRECTIONAL_ISOLATE}`
    : shown;
  return `${isolated} · ${SITE_NAME}`;
}
