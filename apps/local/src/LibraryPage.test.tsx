import {readReaderBuild} from '@typerionlabs/editor/schemas';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

import {ArticleReading} from '#/LibraryPage.tsx';

/*
 * Tests.
 */

test.each([
  ['newer', {version: 99}],
  ['malformed', {version: 4}]
] as const)('an article whose build core reads as %s says why, and draws no reader', (kind, stored) => {
  const reading = readReaderBuild(stored, '');
  expect(reading.kind).toBe(kind);
  if (reading.kind === 'read') {
    return;
  }

  const html = renderToString(
    <ArticleReading reading={reading} sandboxOrigin="https://reader.example.test" />
  );

  expect(html).toContain('role="alert"');
  expect(html).toContain(reading.message.replaceAll("'", '&#x27;'));
});
