import {listTextPlaceholders} from '@typerionlabs/format/cells';

import type {TextRunOutput} from '#/textTemplate.ts';

/** Models the caller's pre-run source/plan capture rather than making the reader re-parse it. */
export function captureTextOutput(source: string, values: readonly string[]): TextRunOutput {
  return {
    source,
    expressions: listTextPlaceholders(source).map(placeholder => placeholder.expression.trim()),
    values
  };
}
