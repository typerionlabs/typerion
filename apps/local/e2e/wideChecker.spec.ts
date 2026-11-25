import {openNotebookText} from './page.fixture.ts';
import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const RESTING_SOURCE = 'export const ok = 1;';
const ARRAY_LENGTH = 50_000;
const UNION_MEMBERS = 5000;
const KEY_MS = 500;
const FIRST_CHECK_MS = 120_000;
const KEY = '0';

/** A real error keeps an earlier clean status from standing in for the check after the measured key. */
const BEFORE_KEY = 'export const ready: 10 = 1';
const AFTER_KEY = `${BEFORE_KEY}${KEY}`;

const WIDE_SOURCES = [
  {
    name: '50,000-value array',
    source: `export const x = [${Array.from({length: ARRAY_LENGTH}, (_, index) => index).join(', ')}];`
  },
  {
    name: '5,000-member union',
    source: `type Member = ${Array.from({length: UNION_MEMBERS}, (_, index) => `'m${index}'`).join(' | ')};\nexport const x: Member = 'm42';`
  }
] as const;

const NOTEBOOK = `---
typerion: 1
title: Checker
summary: Wide code checks while the editor keeps answering keys.
---

\`\`\`ts {#torture}
${RESTING_SOURCE}
\`\`\`
`;

/*
 * Tests.
 */

for (const {name, source} of WIDE_SOURCES) {
  // The checker must leave native keys responsive. Completion alone would miss a blocked editor.
  test(
    `${name} checks while the editor answers a key within 500 ms`,
    {tag: '@timing'},
    async ({page}, testInfo) => {
      test.setTimeout(FIRST_CHECK_MS * 2);
      await openNotebookText(page, 'checker.typerion.md', NOTEBOOK);
      const clean = page.getByRole('status').filter({has: page.getByText(/^No type errors · \d+ ms$/)});
      await expect(clean).toBeVisible({timeout: FIRST_CHECK_MS});
      const editor = page.locator('.cm-content[aria-label="Source of cell torture"]');
      await editor.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.insertText(BEFORE_KEY);
      await expect(
        page.getByRole('status').filter({has: page.getByText(/^[1-9]\d* type errors? · \d+ ms$/)})
      ).toBeVisible({timeout: FIRST_CHECK_MS});

      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.insertText(`${source}\n${BEFORE_KEY}`);
      await page.keyboard.press('ControlOrMeta+End');
      const pressedAt = Date.now();
      await page.keyboard.type(KEY);
      await expect(editor).toContainText(AFTER_KEY);
      const keyMs = Date.now() - pressedAt;
      expect(keyMs).toBeLessThan(KEY_MS);
      await expect(clean).toBeVisible({timeout: FIRST_CHECK_MS});

      await testInfo.attach('wide-checker', {
        body: JSON.stringify({sourceCase: name, keyMs}),
        contentType: 'application/json'
      });
      await page.screenshot({path: testInfo.outputPath('answered.png')});
    }
  );
}
