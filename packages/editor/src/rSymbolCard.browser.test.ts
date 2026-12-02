import axe from 'axe-core';
import {expect, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {mountRCard} from '#/rSymbolCard.fixture.ts';

/*
 * Tests.
 */

test.each(['ts', 'py'] as const)(
  'R keyboard hover follows a %s definition without running R',
  async language => {
    const {view, source, navigation, parent} = mountRCard(language);
    view.focus();
    view.dispatch({selection: {anchor: source.indexOf('amount') + 1}});
    const modifier = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
    await userEvent.keyboard(`{${modifier}>}k{/${modifier}}{${modifier}>}i{/${modifier}}`);
    const action = page.getByRole('button', {name: 'Go to definition', exact: true});
    await expect.element(action, {timeout: 30_000}).toBeVisible();
    await expect.element(action).toHaveAttribute('aria-keyshortcuts', 'F12');
    expect(parent.querySelectorAll('.cm-typerion-symbol-actions button')).toHaveLength(1);
    expect((await axe.run(parent)).violations).toEqual([]);
    await userEvent.click(action);
    await expect.poll(() => navigation.target).toMatchObject({cell: 'owner'});
  }
);
