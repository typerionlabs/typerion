import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {mountRCard} from '#/rSymbolCard.fixture.ts';

/*
 * Tests.
 */

test.each(['ts', 'py'] as const)(
  'R touch selection opens only definition for a %s import',
  async language => {
    const {view, source, navigation, parent} = mountRCard(language);
    view.focus();
    view.dispatch({
      selection: {anchor: source.indexOf('amount'), head: source.length},
      userEvent: 'select.pointer'
    });
    const action = page.getByRole('button', {name: 'Go to definition', exact: true});
    await expect.element(action, {timeout: 30_000}).toBeVisible();
    expect(parent.querySelectorAll('.cm-typerion-symbol-actions button')).toHaveLength(1);
    expect(action.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(action);
    await expect.poll(() => navigation.target).toMatchObject({cell: 'owner'});
  }
);
