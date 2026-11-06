import {describe, expect, it} from 'vite-plus/test';

import {computeCellCompletions} from '#/completion.ts';

/*
 * Constants.
 */

const SOURCE = "import {days} from 'cell:config';\nconst total = days * 2;\nconsole.log(total.toF";

/*
 * Tests.
 */

describe('computeCellCompletions', () => {
  it("inserts at an item's insert span, keeping the text after the cursor", () => {
    const source = `${SOURCE}ed(1));`;
    const completions = computeCellCompletions(
      {
        isIncomplete: false,
        items: [
          {
            label: 'toFixed',
            textEdit: {
              newText: 'toFixed',
              insert: {start: {line: 2, character: 18}, end: {line: 2, character: 21}},
              replace: {start: {line: 2, character: 18}, end: {line: 2, character: 23}}
            }
          }
        ]
      },
      source,
      SOURCE.length
    );

    expect(completions.items[0]?.edit).toEqual({
      from: SOURCE.length - 3,
      to: SOURCE.length,
      insert: 'toFixed'
    });
  });
});
