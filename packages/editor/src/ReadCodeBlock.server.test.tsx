import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

import {ReadCodeBlock} from '#/ReadCodeBlock.tsx';

test('server-renders readable source and escapes HTML-looking code without browser globals', () => {
  expect(typeof document).toBe('undefined');
  const html = renderToString(
    <ReadCodeBlock source={'\nconst planet = "🪐";\r\n<script>bad()</script>\r\n'} language="ts" />
  );
  expect(html).toContain('aria-label="TypeScript source"');
  expect(html).toContain('tabindex="0"');
  expect(html).not.toContain('<script>');
});
