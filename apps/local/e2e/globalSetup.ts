import {chromium} from '@playwright/test';
import type {FullConfig} from '@playwright/test';

import {waitForHydration} from './page.fixture.ts';

/*
 * Constants.
 */

const WARMUP_TITLE = 'E2e warmup';

// Code, live prose and Sources exercise the draft modules before the timed cases request them.
const WARMUP_TEXT = `---
typerion: 1
title: ${WARMUP_TITLE}
summary: ''
---

\`\`\`ts {#ready}
export const answer = 42;
\`\`\`

<!-- cell text -->
Warm \${cell.ready.answer}. See [@warm].

\`\`\`bibtex {.references}
@misc{warm, title={Warmup}}
\`\`\`
`;

/*
 * Script.
 */

/** @sideEffect Warms the existing server's draft modules in a disposable browser context. */
export default async function warmDraftPage(config: FullConfig): Promise<void> {
  const project = config.projects[0];
  const baseURL = project?.use.baseURL;
  if (project === undefined || baseURL === undefined) {
    throw new Error('E2e draft warmup needs the configured app URL.');
  }
  const browser = await chromium.launch({channel: project.use.channel});
  try {
    const page = await browser.newPage({baseURL});
    page.setDefaultTimeout(project.timeout);
    await page.goto('/');
    await waitForHydration(page);
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('region', {name: 'Open notebook', exact: true}).locator('label[for]').click();
    const picker = await choosing;
    await picker.setFiles({
      name: 'warmup.typerion.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(WARMUP_TEXT)
    });
    await page.waitForURL(/\/drafts\/[a-z2-7]+\/edit$/);
    await page.getByRole('heading', {name: WARMUP_TITLE, exact: true}).waitFor();
    await page.locator('.cm-content[aria-label="Source of cell ready"]').waitFor();
    await page.getByRole('article', {name: 'Cell text'}).getByText('Warm 42. See', {exact: false}).waitFor();
    await page.getByRole('textbox', {name: 'Notebook sources', exact: true}).waitFor();
  } finally {
    await browser.close();
  }
}
