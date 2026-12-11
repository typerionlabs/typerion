import {SITE_DESCRIPTION} from '#/lib/siteDescription.ts';

/*
 * Constants.
 */

const BROWSER_STORAGE_SENTENCE = 'Drafts stay in this browser.';

const FOLDER_STORAGE_SENTENCE = 'Notebooks save to this folder.';

/*
 * Helpers.
 */

/**
 * The home page's lede, saying where notebooks live: in this browser, or in the folder the command opened.
 */
export function computeHomeLede(storage: 'browser' | 'folder'): string {
  return `${SITE_DESCRIPTION} ${storage === 'folder' ? FOLDER_STORAGE_SENTENCE : BROWSER_STORAGE_SENTENCE}`;
}
