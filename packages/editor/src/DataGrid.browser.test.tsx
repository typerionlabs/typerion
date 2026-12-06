import '#/index.css';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import {parseCsv, readTableFile} from '@typerionlabs/format/data';
import type {DataSettings} from '@typerionlabs/format/data';
import axe from 'axe-core';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {CellMenu} from '#/CellMenu.tsx';
import type {CellActions} from '#/CellMenu.tsx';
import {DataGrid} from '#/DataGrid.tsx';
import {createEditorRegistry} from '#/editorRegistry.ts';
import {keyBindingsChanged} from '#/state/preferences.ts';
import type {KeyBindings} from '#/state/preferences.ts';
import {createEditorStore} from '#/state/store.ts';
import type {DataGridActions} from '#/types/dataGrid.ts';
import type {CellSourceView} from '#/types/source.ts';

const SOURCE = 'name,count,checked\nmilo,10,yes\nVega,20,no';
const SETTINGS: DataSettings = {key: 'name', set: [], types: []};
const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 844;

/** Narrower than a seven-digit row number. */
const NARROW_ROW_HEADER = '24px';

const ACTIONS: CellActions = {
  readParts: ['output'],
  onReadPartsChange: () => undefined,
  isPreview: false,
  onTogglePreview: () => undefined,
  onRename: () => undefined,
  onAddBelow: () => undefined,
  onMoveUp: undefined,
  onMoveDown: undefined,
  onDelete: () => undefined
};

test('authored numeric cells keep their stated precision outside the editing field', async () => {
  const screen = await render(<Grid source={'value\n1.618033988749895\n5.670374419e-8\n1.2300000'} />);
  expect(field(screen.container, 0, 0).textContent).toBe('1.618033988749895');
  expect(field(screen.container, 1, 0).textContent).toBe('5.670374419 × 10⁻⁸');
  expect(field(screen.container, 2, 0).textContent).toBe('1.2300000');
  await userEvent.dblClick(field(screen.container, 1, 0));
  await expect.element(screen.getByRole('textbox', {name: 'Value'})).toHaveValue('5.670374419e-8');
});

test('typing, Enter growth, cancellation and undo/redo preserve CSV and focus', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  const count = field(screen.container, 0, 1);
  await userEvent.dblClick(count);
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '15');
  await userEvent.keyboard('{Enter}');
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe(SOURCE.replace('milo,10', 'milo,15'));
  expect(document.activeElement).toBe(field(screen.container, 1, 1));
  await userEvent.keyboard('x{Escape}');
  expect(field(screen.container, 1, 1).textContent).toBe('20');
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect
    .element(screen.getByLabelText('Stored CSV'))
    .toHaveTextContent(SOURCE, {normalizeWhitespace: false});
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe(SOURCE.replace('milo,10', 'milo,15'));
  await userEvent.keyboard('{Enter}');
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '30');
  await userEvent.keyboard('{Enter}');
  expect(document.activeElement).toBe(field(screen.container, 2, 1));
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  expect(screen.getByRole('grid').element().getAttribute('aria-rowcount')).toBe('3');
});

test('the status line sets identifiers as code and reads as the same sentence as the column tooltip', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.click(field(screen.container, 0, 0));
  const status = [...screen.container.querySelectorAll('p')].find(line =>
    line.textContent?.startsWith('Import rows')
  );
  expect(status?.textContent).toBe(
    'Import rows for the whole table, or byKey or byName to look up a row by its unique name.'
  );
  expect([...(status?.querySelectorAll('code') ?? [])].map(code => code.textContent)).toEqual([
    'rows',
    'byKey',
    'byName'
  ]);
  await userEvent.click(field(screen.container, 0, 1));
  const plain = [...screen.container.querySelectorAll('p')].find(line =>
    line.textContent?.startsWith('Each count')
  );
  expect(plain?.textContent).toBe('Each count is a number. Its type is Row["count"].');
  expect([...(plain?.querySelectorAll('code') ?? [])].map(code => code.textContent)).toEqual([
    'Row["count"]'
  ]);
  const typeLabel = [...screen.container.querySelectorAll('[title]')].find(label =>
    label.getAttribute('title')?.startsWith('Each count')
  );
  expect(typeLabel?.getAttribute('title')).toBe(plain?.textContent);
});

test("the column's help waits for a cell to take focus, in the same reserved row", async () => {
  const screen = await render(<Grid source={SOURCE} />);
  const line = screen.container.querySelector('[data-dropping] > p');
  const height = line?.getBoundingClientRect().height;
  expect(line?.textContent).toBe('');
  expect(height).toBeGreaterThan(0);

  await userEvent.click(field(screen.container, 0, 1));

  await expect.poll(() => line?.textContent).toBe('Each count is a number. Its type is Row["count"].');
  expect(line?.getBoundingClientRect().height).toBe(height);
});

test('selection copies and cuts a range, paste grows it and normalizes checkbox values', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.click(field(screen.container, 0, 1));
  await userEvent.keyboard('{Shift>}{ArrowDown}{/Shift}');
  await expect.element(screen.getByText('2 values · sum 30')).toBeVisible();
  const copied = clipboard('');
  document.activeElement!.dispatchEvent(
    new ClipboardEvent('copy', {bubbles: true, cancelable: true, clipboardData: copied})
  );
  expect(copied.getData('text/plain')).toBe('10\n20');
  document.activeElement!.dispatchEvent(
    new ClipboardEvent('cut', {bubbles: true, cancelable: true, clipboardData: clipboard('')})
  );
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe('name,count,checked\nmilo,,yes\nVega,,no');
  await userEvent.click(field(screen.container, 0, 1));
  const pasted = clipboard('3\ty\n4\t0\n5\tyes');
  document.activeElement!.dispatchEvent(
    new ClipboardEvent('paste', {bubbles: true, cancelable: true, clipboardData: pasted})
  );
  await expect
    .element(screen.getByLabelText('Stored CSV'))
    .toHaveTextContent('name,count,checked\nmilo,3,true\nVega,4,false\n,5,true', {
      normalizeWhitespace: false
    });
  expect(screen.container.querySelectorAll('[role="gridcell"][aria-selected="true"]')).toHaveLength(6);
});

test('checkbox activation keeps the grid roving tab stop and changes a typed value', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.click(field(screen.container, 0, 0));
  await userEvent.keyboard('{ArrowRight}{ArrowRight} ');
  await expect.element(screen.getByRole('checkbox', {name: 'milo, checked'})).not.toBeChecked();
  expect(document.activeElement).toBe(field(screen.container, 0, 2));
  expect(screen.getByRole('checkbox', {name: 'milo, checked'}).element().tabIndex).toBe(-1);
  const label = screen.getByRole('checkbox', {name: 'milo, checked'}).element().closest('label');
  if (label === null) {
    throw new Error('The checkbox has no visible Aria label.');
  }
  await userEvent.click(page.elementLocator(label));
  await expect.element(screen.getByRole('checkbox', {name: 'milo, checked'})).toBeChecked();
  expect(document.activeElement).toBe(field(screen.container, 0, 2));
});

test.each([
  {activation: 'Enter', key: '{Enter}', draft: 'not a boolean'},
  {activation: 'F2', key: '{F2}', draft: 'not a boolean'},
  {activation: 'typing', key: 'x', draft: 'x'},
  {activation: 'Space', key: ' ', draft: ' '},
  {activation: 'double-click', key: undefined, draft: 'not a boolean'},
  {activation: 'touch', key: undefined, draft: 'not a boolean'},
  {activation: 'Vim i', key: 'i', draft: 'not a boolean'}
])(
  'review.boolean.invalid: $activation edits invalid raw text instead of toggling it',
  async ({activation, key, draft}) => {
    const raw = 'not a boolean';
    const source = `name,checked,note\nmilo,${raw},untouched\nVega,yes,kept`;
    const columns: DataSettings = {
      key: 'name',
      set: [],
      types: [{name: 'checked', type: 'boolean'}]
    };
    const screen = await render(
      <Grid
        source={source}
        initialColumns={columns}
        initialKeyBindings={activation === 'Vim i' ? 'vim' : 'standard'}
      />
    );
    const target = field(screen.container, 0, 1);
    expect(target.querySelector('input[type="checkbox"]')).toBeNull();
    expect(target.textContent).toContain(raw);
    if (key !== undefined) {
      await userEvent.click(target);
      await userEvent.keyboard(key);
    } else if (activation === 'touch') {
      target.dispatchEvent(
        new PointerEvent('pointerdown', {pointerType: 'touch', pointerId: 1, isPrimary: true, bubbles: true})
      );
      target.dispatchEvent(new MouseEvent('click', {bubbles: true}));
      await expect.poll(() => document.activeElement).toBe(target);
      target.dispatchEvent(
        new PointerEvent('pointerdown', {pointerType: 'touch', pointerId: 1, isPrimary: true, bubbles: true})
      );
      target.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    } else {
      await userEvent.dblClick(target);
    }
    expect(screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
    const input = screen.getByRole('textbox', {name: 'Value'});
    await expect.element(input).toHaveValue(draft);
    await userEvent.fill(input, 'still invalid');
    await userEvent.keyboard('{Enter}');
    await expect
      .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
      .toBe(source.replace(raw, 'still invalid'));
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
  }
);

test('header rename follows key metadata, column role changes undo with CSV', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.dblClick(field(screen.container, -1, 0));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), 'person');
  await userEvent.keyboard('{Enter}');
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual({key: 'person', set: [], types: []});
  await userEvent.click(screen.getByRole('button', {name: 'Options for column count'}));
  await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'One of a fixed set'}));
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual({key: 'person', set: ['count'], types: []});
  await userEvent.click(field(screen.container, 0, 1));
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual({key: 'person', set: [], types: []});
});

test('review.duplicate.metadata: deleting one duplicate preserves the surviving named settings', async () => {
  const source = 'shared,shared,tail\nfirst,second,kept';
  const deleted = 'shared,tail\nsecond,kept';
  const columns: DataSettings = {
    key: 'shared',
    set: ['shared', 'tail'],
    types: [
      {name: 'shared', type: 'text'},
      {name: 'tail', type: 'text'}
    ]
  };
  const screen = await render(<Grid source={source} initialColumns={columns} />);
  const firstHeader = page.elementLocator(field(screen.container, -1, 0));
  await userEvent.click(firstHeader.getByRole('button', {name: 'Options for column shared'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Delete column shared'}));
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(deleted);
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual(columns);
  await userEvent.click(field(screen.container, 0, 0));
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(deleted);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
});

test('review.duplicate.metadata: renaming the second duplicate preserves the unchanged named settings', async () => {
  const source = 'shared,shared,tail\nfirst,second,kept';
  const columns: DataSettings = {
    key: 'shared',
    set: ['shared', 'tail'],
    types: [
      {name: 'shared', type: 'text'},
      {name: 'tail', type: 'text'}
    ]
  };
  const screen = await render(<Grid source={source} initialColumns={columns} />);
  await userEvent.dblClick(field(screen.container, -1, 1));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), 'other');
  await userEvent.keyboard('{Enter}');
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe('shared,other,tail\nfirst,second,kept');
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual({
      key: 'shared',
      set: ['shared', 'tail'],
      types: [
        {name: 'shared', type: 'text'},
        {name: 'tail', type: 'text'}
      ]
    });
});

test('review.ragged.add-column: a new named column is empty before every authored overflow field', async () => {
  const source = 'a,b\n1,2,"extra,one"\n3,4,"quote""kept",last';
  const columns: DataSettings = {key: 'a', set: [], types: []};
  const screen = await render(<Grid source={source} initialColumns={columns} />);
  await userEvent.click(screen.getByRole('button', {name: 'Add column', exact: true}));
  await expect.poll(() => field(screen.container, 0, 2).textContent).toBe('');
  await expect.poll(() => field(screen.container, 1, 2).textContent).toBe('');
  await userEvent.dblClick(field(screen.container, -1, 2));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), 'added');
  await userEvent.keyboard('{Enter}');
  await expect
    .poll(() =>
      parseCsv(screen.getByLabelText('Stored CSV').element().textContent ?? '').records.map(record =>
        record.map(value => value.value)
      )
    )
    .toEqual([
      ['a', 'b', 'added'],
      ['1', '2', '', 'extra,one'],
      ['3', '4', '', 'quote"kept', 'last']
    ]);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual({
    key: 'a',
    set: [],
    types: []
  });
});

test('real column and row menus move with the keyboard and return focus to their pressed buttons', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  const columnButton = screen.getByRole('button', {name: 'Options for column count'});
  await columnButton.click();
  await expect.element(screen.getByRole('menuitemradio', {name: 'Automatic: Number'})).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}{Enter}');
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual({key: 'name', set: [], types: [{name: 'count', type: 'number'}]});
  await expect.element(columnButton).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect
    .element(screen.getByRole('menuitemradio', {name: 'Number', exact: true}))
    .toHaveAttribute('aria-checked', 'true');
  await userEvent.keyboard('{Escape}');
  await expect.element(columnButton).toHaveFocus();
  const rowButton = screen.getByRole('button', {name: 'Options for row 1'});
  await rowButton.click();
  await expect.element(screen.getByRole('menuitem', {name: 'Insert row above'})).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(screen.getByRole('menuitem', {name: 'Insert row below'})).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await expect.element(rowButton).toHaveFocus();
});

test('a row number wider than its column stays on one line and ends in an ellipsis', async () => {
  const screen = await render(<Grid source={'name,count\nrow0,0'} />);
  const rowButton = screen.getByRole('button', {name: 'Options for row 1'}).element();
  const oneLineHeight = rowButton.getBoundingClientRect().height;
  const cell = rowButton.parentElement;
  if (!(cell instanceof HTMLElement)) {
    throw new Error('Expected the row number in its row header.');
  }
  cell.style.width = NARROW_ROW_HEADER;
  rowButton.querySelector('span')?.replaceChildren('1000000');

  const text = rowButton.querySelector('span');
  expect(rowButton.getBoundingClientRect().height).toBe(oneLineHeight);
  expect(text === null ? undefined : getComputedStyle(text).textOverflow).toBe('ellipsis');
  expect(text === null ? 0 : text.scrollWidth).toBeGreaterThan(text?.clientWidth ?? 0);
});

test('scrolling an anchored row out of the virtual window dismisses its menu without changing source', async () => {
  const source = 'name,count\n' + Array.from({length: 2000}, (_, index) => `row${index},${index}`).join('\n');
  const screen = await render(<Grid source={source} />);
  const rowButton = screen.getByRole('button', {name: 'Options for row 1'});
  await rowButton.click();
  await expect.element(screen.getByRole('menu')).toBeVisible();
  const viewport = screen.getByRole('grid', {includeHidden: true}).element().parentElement!;
  viewport.scrollTop = viewport.scrollHeight;
  viewport.dispatchEvent(new Event('scroll'));
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(rowButton).not.toBeInTheDocument();
  await expect
    .element(screen.getByLabelText('Stored CSV'))
    .toHaveTextContent(source, {normalizeWhitespace: false});
});

test('Find spans a narrow data grid instead of keeping its desktop width', async () => {
  const opening = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(opening.width, opening.height));
  await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
  const source = 'name,count\n' + Array.from({length: 30}, (_, index) => `row${index},${index}`).join('\n');
  const screen = await render(<Grid source={source} />);
  const search = screen.getByRole('searchbox', {name: 'Find in data cell observations'});
  const grid = screen.getByRole('grid').element();
  expect(search.element().getBoundingClientRect().width).toBe(
    grid.parentElement!.parentElement!.getBoundingClientRect().width
  );
});

test('a revealed field outside the virtual window scrolls, renders and receives focus; find also reaches it', async () => {
  const holder: {view: CellSourceView | undefined} = {view: undefined};
  const source = 'name,count\n' + Array.from({length: 2000}, (_, index) => `row${index},${index}`).join('\n');
  const screen = await render(
    <Grid
      source={source}
      onViewChange={view => {
        holder.view = view;
      }}
    />
  );
  expect(screen.container.querySelectorAll('[role="row"]').length).toBeLessThan(40);
  const from = source.indexOf('row1500');
  holder.view!.reveal({from, to: from + 'row1500'.length}, 'focus');
  await vi.waitFor(() => expect(document.activeElement).toBe(field(screen.container, 1500, 0)));
  expect(screen.container.querySelectorAll('[role="row"]').length).toBeLessThan(40);
  await userEvent.fill(screen.getByRole('searchbox', {name: 'Find in data cell observations'}), 'row1999');
  await expect.element(screen.getByText('1 of 1')).toBeVisible();
  await vi.waitFor(() => expect(field(screen.container, 1999, 0).textContent).toBe('row1999'));
  holder.view!.applyEdits([{from: 0, to: 4, insert: 'person'}]);
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual({key: 'person', set: [], types: []});
});

test('selecting an overflow field clears that field, not its named neighbor, and undo restores it', async () => {
  const source = 'a,b\n1,2,extra';
  const columns: DataSettings = {key: 'a', set: [], types: []};
  const screen = await render(<Grid source={source} initialColumns={columns} />);
  await userEvent.click(field(screen.container, 0, 2));
  await userEvent.keyboard('{Delete}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe('a,b\n1,2,');
  expect(field(screen.container, 0, 1).textContent).toBe('2');
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
});

test('overflow fields stay aligned in their actual row without changing the authored header', async () => {
  const source = 'a,b\n1,2,extra\n3,4,tail';
  const screen = await render(<Grid source={source} />);
  for (const row of [0, 1]) {
    const named = field(screen.container, row, 1);
    const overflow = field(screen.container, row, 2);
    await expect
      .poll(() => Math.abs(overflow.getBoundingClientRect().top - named.getBoundingClientRect().top))
      .toBeLessThan(1);
    expect(overflow.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      named.getBoundingClientRect().right - 1
    );
  }
  expect(screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
});

test('moving from overflow into a shorter header keeps editing and Escape on a rendered field', async () => {
  const source = 'a,b\n1,2,extra';
  const screen = await render(<Grid source={source} />);
  await userEvent.click(field(screen.container, 0, 2));
  await userEvent.keyboard('{ArrowUp}');
  await vi.waitFor(() => expect(document.activeElement).toBe(field(screen.container, -1, 1)));
  await userEvent.keyboard('{Enter}');
  const input = screen.getByRole('textbox', {name: 'Value'});
  await expect.element(input).toHaveFocus();
  await expect.element(input).toHaveValue('b');
  await userEvent.fill(input, 'cancel this');
  await userEvent.keyboard('{Escape}');
  await vi.waitFor(() => expect(document.activeElement).toBe(field(screen.container, -1, 1)));
  expect(screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
});

test('Vim moves from overflow to a rendered shorter-row field before deleting and undoing that row', async () => {
  const source = 'a,b\n1,2,extra\n3,4';
  const screen = await render(<Grid source={source} initialKeyBindings="vim" />);
  await userEvent.click(field(screen.container, 0, 2));
  await userEvent.keyboard('j');
  await vi.waitFor(() => expect(document.activeElement).toBe(field(screen.container, 1, 1)));
  await userEvent.keyboard('dd');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe('a,b\n1,2,extra');
  await userEvent.keyboard('u');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
});

test.each(['navigation', 'editing'] as const)(
  'Tab follows actual ragged-row fields during %s without trapping focus or skipping overflow',
  async mode => {
    const source = 'a,b\n1,2,extra\n3,4';
    const screen = await render(<Grid source={source} />);
    const header = field(screen.container, -1, 1);
    if (mode === 'editing') {
      await userEvent.dblClick(header);
      await expect.element(screen.getByRole('textbox', {name: 'Value'})).toHaveValue('b');
    } else {
      await userEvent.click(header);
    }
    await userEvent.keyboard('{Tab}');
    await vi.waitFor(() => expect(document.activeElement).toBe(field(screen.container, 0, 0)));

    const last = field(screen.container, 1, 1);
    if (mode === 'editing') {
      await userEvent.dblClick(last);
      await expect.element(screen.getByRole('textbox', {name: 'Value'})).toHaveValue('4');
    } else {
      await userEvent.click(last);
    }
    await userEvent.keyboard('{Tab}');
    await vi.waitFor(() => expect(document.activeElement).toBe(field(screen.container, 2, 0)));
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await vi.waitFor(() => expect(document.activeElement).toBe(field(screen.container, 1, 1)));
    await userEvent.click(field(screen.container, 1, 0));
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await vi.waitFor(() => expect(document.activeElement).toBe(field(screen.container, 0, 2)));
    expect(screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
  }
);

test.each(['field', 'settings'] as const)(
  'a %s mutation after source header removal preserves overflow fields and complete undo/redo state',
  async mutation => {
    const source = 'name,note,tail,last\nmilo,"comma,value","quote""kept",\nVega,visible,second,last';
    const columns: DataSettings = {key: 'name', set: [], types: [{name: 'note', type: 'text'}]};
    const holder: {view: CellSourceView | undefined} = {view: undefined};
    const screen = await render(
      <Grid
        source={source}
        initialColumns={columns}
        onViewChange={view => {
          holder.view = view;
        }}
      />
    );
    const snapshot = () => ({
      source: screen.getByLabelText('Stored CSV').element().textContent,
      columns: JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')
    });
    const removed = source.replace('name,note,tail,last', 'name,note');
    holder.view!.applyEdits([{from: 'name,note'.length, to: source.indexOf('\n'), insert: ''}]);
    await expect.poll(snapshot).toEqual({source: removed, columns});
    expect(field(screen.container, 0, 1).textContent).toBe('comma,value');
    expect(field(screen.container, 1, 1).textContent).toBe('visible');
    if (mutation === 'field') {
      await userEvent.dblClick(field(screen.container, 0, 0));
      await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), 'Altair');
      await userEvent.keyboard('{Enter}');
    } else {
      await userEvent.click(screen.getByRole('button', {name: 'Options for column note'}));
      await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'One of a fixed set'}));
    }
    const edited = {
      source: mutation === 'field' ? removed.replace('milo,', 'Altair,') : removed,
      columns: mutation === 'field' ? columns : {key: 'name', set: ['note'], types: []}
    };
    await expect.poll(snapshot).toEqual(edited);
    await userEvent.click(field(screen.container, 0, 0));
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(snapshot).toEqual({source: removed, columns});
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(snapshot).toEqual({source, columns});
    expect(field(screen.container, 0, 2).textContent).toBe('quote"kept');
    expect(field(screen.container, 1, 3).textContent).toBe('last');
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await expect.poll(snapshot).toEqual({source: removed, columns});
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await expect.poll(snapshot).toEqual(edited);
  }
);

test.each(['field', 'settings'] as const)(
  'an unfinished quoted source suffix refuses a %s mutation without changing source, settings or history',
  async mutation => {
    const source = 'name,note\nmilo,kept\nVega,tail';
    const columns: DataSettings = {key: 'name', set: [], types: [{name: 'note', type: 'text'}]};
    const holder: {view: CellSourceView | undefined} = {view: undefined};
    const screen = await render(
      <Grid
        source={source}
        initialColumns={columns}
        onViewChange={view => {
          holder.view = view;
        }}
      />
    );
    const snapshot = () => ({
      source: screen.getByLabelText('Stored CSV').element().textContent,
      columns: JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')
    });
    const unfinished = source.replace('tail', '"unfinished,🛰\nrest');
    holder.view!.applyEdits([
      {from: source.indexOf('tail'), to: source.length, insert: '"unfinished,🛰\nrest'}
    ]);
    await expect.poll(snapshot).toEqual({source: unfinished, columns});
    const repaired = `${unfinished}"`;
    holder.view!.applyEdits([{from: unfinished.length, to: unfinished.length, insert: '"'}]);
    await expect.poll(snapshot).toEqual({source: repaired, columns});
    expect(field(screen.container, 1, 1).textContent).toBe('unfinished,🛰\nrest');
    await userEvent.click(field(screen.container, 0, 1));
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(snapshot).toEqual({source: unfinished, columns});
    if (mutation === 'field') {
      await userEvent.keyboard('{Delete}');
    } else {
      await userEvent.click(screen.getByRole('button', {name: 'Options for column note'}));
      await userEvent.click(screen.getByRole('menuitemcheckbox', {name: 'One of a fixed set'}));
    }
    await expect.element(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('alert').element().textContent).toMatch(/quot|incomplete|unfinished|csv/i);
    expect(snapshot()).toEqual({source: unfinished, columns});
    expect(field(screen.container, 0, 1).textContent).toBe('kept');
    await userEvent.click(field(screen.container, 0, 1));
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await expect.poll(snapshot).toEqual({source: repaired, columns});
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(snapshot).toEqual({source: unfinished, columns});
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(snapshot).toEqual({source, columns});
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await expect.poll(snapshot).toEqual({source: unfinished, columns});
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await expect.poll(snapshot).toEqual({source: repaired, columns});
  }
);

test('deleting the last named column refuses overflow without changing source, settings or history', async () => {
  const source = 'name,note,tail\nmilo,"comma,value",\nVega,"quote""kept",last';
  const columns: DataSettings = {key: 'name', set: [], types: [{name: 'name', type: 'text'}]};
  const holder: {view: CellSourceView | undefined} = {view: undefined};
  const screen = await render(
    <Grid
      source={source}
      initialColumns={columns}
      onViewChange={view => {
        holder.view = view;
      }}
    />
  );
  const snapshot = () => ({
    source: screen.getByLabelText('Stored CSV').element().textContent,
    columns: JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')
  });
  const ragged = source.replace('name,note,tail', 'name');
  holder.view!.applyEdits([{from: 'name'.length, to: source.indexOf('\n'), insert: ''}]);
  await expect.poll(snapshot).toEqual({source: ragged, columns});
  holder.view!.applyEdits([{from: 'name'.length, to: 'name'.length, insert: ',note,tail'}]);
  await expect.poll(snapshot).toEqual({source, columns});
  await userEvent.click(field(screen.container, 0, 0));
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(snapshot).toEqual({source: ragged, columns});
  await userEvent.click(screen.getByRole('button', {name: 'Options for column name'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Delete column name'}));
  await expect.element(screen.getByRole('alert')).toBeVisible();
  expect(screen.getByRole('alert').element().textContent).toMatch(/extra|overflow|values/i);
  expect(snapshot()).toEqual({source: ragged, columns});
  expect(field(screen.container, -1, 0).textContent).toContain('name');
  expect(field(screen.container, 0, 0).textContent).toBe('milo');
  await userEvent.click(field(screen.container, 0, 0));
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  await expect.poll(snapshot).toEqual({source, columns});
  expect(field(screen.container, 0, 1).textContent).toBe('comma,value');
  expect(field(screen.container, 1, 1).textContent).toBe('quote"kept');
  expect(field(screen.container, 1, 2).textContent).toBe('last');
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(snapshot).toEqual({source: ragged, columns});
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(snapshot).toEqual({source, columns});
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  await expect.poll(snapshot).toEqual({source: ragged, columns});
});

test('CSV file replacement and append match columns by name and keep applicable schema', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  await userEvent.upload(input, new File(['count,name,extra\n30,Altair,x'], 'more.csv', {type: 'text/csv'}));
  await userEvent.click(screen.getByRole('button', {name: 'Add its rows'}));
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe('name,count,checked,extra\nmilo,10,true,\nVega,20,false,\nAltair,30,,x');
  await userEvent.upload(input, new File(['name,count\nRigel,40'], 'replace.csv', {type: 'text/csv'}));
  await userEvent.click(screen.getByRole('button', {name: 'Replace the table'}));
  await expect
    .element(screen.getByLabelText('Stored CSV'))
    .toHaveTextContent('name,count\nRigel,40', {normalizeWhitespace: false});
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual(SETTINGS);
});

test('a validated CSV replacement repairs unfinished source and restores source and settings through undo/redo', async () => {
  const source = 'name,kind,note\nmilo,a,kept\nVega,b,tail';
  const columns: DataSettings = {key: 'name', set: ['kind'], types: [{name: 'note', type: 'text'}]};
  const holder: {view: CellSourceView | undefined} = {view: undefined};
  const screen = await render(
    <Grid
      source={source}
      initialColumns={columns}
      onViewChange={view => {
        holder.view = view;
      }}
    />
  );
  const snapshot = () => ({
    source: screen.getByLabelText('Stored CSV').element().textContent,
    columns: JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')
  });
  const unfinished = source.replace('tail', '"unfinished,🛰\nrest');
  holder.view!.applyEdits([{from: source.indexOf('tail'), to: source.length, insert: '"unfinished,🛰\nrest'}]);
  await expect.poll(snapshot).toEqual({source: unfinished, columns});
  const replacement = 'note,name\nreplacement,Altair';
  const replacementColumns: DataSettings = {
    key: 'name',
    set: [],
    types: [{name: 'note', type: 'text'}]
  };
  const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  await userEvent.upload(input, new File([replacement], 'repair.csv', {type: 'text/csv'}));
  await userEvent.click(screen.getByRole('button', {name: 'Replace the table'}));
  await expect.poll(snapshot).toEqual({source: replacement, columns: replacementColumns});
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
  expect(field(screen.container, 0, 0).textContent).toBe('replacement');
  expect(field(screen.container, 0, 1).textContent).toBe('Altair');
  await userEvent.click(field(screen.container, 0, 0));
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(snapshot).toEqual({source: unfinished, columns});
  expect(field(screen.container, 0, 0).textContent).toBe('milo');
  expect(field(screen.container, 0, 2).textContent).toBe('kept');
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(snapshot).toEqual({source, columns});
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  await expect.poll(snapshot).toEqual({source: unfinished, columns});
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  await expect.poll(snapshot).toEqual({source: replacement, columns: replacementColumns});
});

test.each(['replace', 'append'])(
  'a %s CSV import publishes every field with LF body text and a writable raw header name',
  async mode => {
    const name = 'raw\r\nheader';
    const source = `name,"${name}",tail\noriginal,kept,start`;
    const columns: DataSettings = {key: 'name', set: [name], types: [{name, type: 'text'}]};
    const screen = await render(<Grid source={source} initialColumns={columns} />);
    const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const external = `name,"${name}",tail\r\nmilo,"one\rtwo\r\nthree\nfour",\r\nrigel,"comma,value","quote""kept"\r\n`;
    await userEvent.upload(input, new File([external], 'mixed.csv', {type: 'text/csv'}));
    await userEvent.click(
      screen.getByRole('button', {name: mode === 'replace' ? 'Replace the table' : 'Add its rows'})
    );
    const previous = mode === 'append' ? 'original,kept,start\n' : '';
    const expected = `name,"${name}",tail\n${previous}milo,"one\ntwo\nthree\nfour",\nrigel,"comma,value","quote""kept"`;
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(expected);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
    expectNotebookRoundTrip(screen.getByLabelText('Stored CSV').element().textContent ?? '', columns);
    await userEvent.click(field(screen.container, 0, 0));
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(expected);
    expectNotebookRoundTrip(screen.getByLabelText('Stored CSV').element().textContent ?? '', columns);
  }
);

test.each(['standard', 'vim'] as const)(
  'body paste keeps all fields and names while publishing writable LF row text (%s keys)',
  async keyBindings => {
    const name = 'raw\r\nheader';
    const source = `name,"${name}",tail\noriginal,kept,start`;
    const columns: DataSettings = {key: 'name', set: [name], types: [{name, type: 'text'}]};
    const screen = await render(
      <Grid source={source} initialColumns={columns} initialKeyBindings={keyBindings} />
    );
    await userEvent.click(field(screen.container, 0, 0));
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: clipboard('milo\t"one\rtwo\r\nthree"\t\nrigel\t"comma,value"\t"quote""kept"')
      })
    );
    const expected = `name,"${name}",tail\nmilo,"one\ntwo\nthree",\nrigel,"comma,value","quote""kept"`;
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(expected);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
    expectNotebookRoundTrip(screen.getByLabelText('Stored CSV').element().textContent ?? '', columns);
    await expect.poll(() => document.activeElement).toBe(field(screen.container, 1, 2));
    await userEvent.keyboard(keyBindings === 'vim' ? 'u' : '{Control>}z{/Control}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
    await expect.poll(() => document.activeElement).toBe(field(screen.container, 0, 2));
    await userEvent.keyboard(
      keyBindings === 'vim' ? '{Control>}r{/Control}' : '{Control>}{Shift>}z{/Shift}{/Control}'
    );
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(expected);
    await expect.poll(() => document.activeElement).toBe(field(screen.container, 0, 2));
    expectNotebookRoundTrip(screen.getByLabelText('Stored CSV').element().textContent ?? '', columns);
  }
);

test('external source edits and document history publish writable rows with exact renamed headers', async () => {
  const name = 'raw\rheader';
  const renamed = 'renamed\r\nheader';
  const source = `"${name}",tail\n"one\ntwo",last\n"keep\nall",next`;
  const columns: DataSettings = {key: name, set: ['tail'], types: [{name, type: 'text'}]};
  const holder: {view: CellSourceView | undefined} = {view: undefined};
  const screen = await render(
    <Grid
      source={source}
      initialColumns={columns}
      onViewChange={view => {
        holder.view = view;
      }}
    />
  );
  await expect.poll(() => holder.view).toBeDefined();
  const from = source.indexOf('one');
  holder.view!.applyEdits([
    {from: 0, to: name.length + 2, insert: `"${renamed}"`},
    {from, to: from + 'one\ntwo'.length, insert: 'x\r\ny\rz'}
  ]);
  const expected = `"${renamed}",tail\n"x\ny\nz",last\n"keep\nall",next`;
  const nextColumns: DataSettings = {
    key: renamed,
    set: ['tail'],
    types: [{name: renamed, type: 'text'}]
  };
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(expected);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(nextColumns);
  expectNotebookRoundTrip(screen.getByLabelText('Stored CSV').element().textContent ?? '', nextColumns);
  await userEvent.click(field(screen.container, 0, 0));
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
  expectNotebookRoundTrip(screen.getByLabelText('Stored CSV').element().textContent ?? '', columns);
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(expected);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(nextColumns);
  expectNotebookRoundTrip(screen.getByLabelText('Stored CSV').element().textContent ?? '', nextColumns);
});

test('a phone grid preserves native value input and has no axe violations', async () => {
  const opening = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(opening.width, opening.height));
  await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.dblClick(field(screen.container, 0, 1));
  const input = screen.getByRole('textbox', {name: 'Value'});
  await expect.element(input).toHaveFocus();
  expect(input.element().getAttribute('inputmode')).toBe('decimal');
  await userEvent.fill(input, '12.5');
  await userEvent.keyboard('{Enter}');
  const result = await axe.run(screen.container);
  expect(result.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)}))).toEqual([]);
});

test('the run shortcut commits the current input before asking the notebook to run', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.dblClick(field(screen.container, 0, 1));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '25');
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe(SOURCE.replace('milo,10', 'milo,25'));
  await expect.element(screen.getByLabelText('Run requests')).toHaveTextContent('1');
});

test('a header paste preserves its words and moves schema names atomically through undo', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.click(field(screen.container, -1, 0));
  document.activeElement!.dispatchEvent(
    new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: clipboard('person\tcount\tyes')
    })
  );
  await expect
    .element(screen.getByLabelText('Stored CSV'))
    .toHaveTextContent(SOURCE.replace('name,count,checked', 'person,count,yes'), {
      normalizeWhitespace: false
    });
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual({key: 'person', set: [], types: []});
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect
    .element(screen.getByLabelText('Stored CSV'))
    .toHaveTextContent(SOURCE, {normalizeWhitespace: false});
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual(SETTINGS);
});

test('an IME Enter finalizes composition without prematurely committing the field', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.dblClick(field(screen.container, 0, 1));
  const input = screen.getByRole('textbox', {name: 'Value'});
  await userEvent.fill(input, '12');
  input
    .element()
    .dispatchEvent(
      new KeyboardEvent('keydown', {key: 'Enter', isComposing: true, bubbles: true, cancelable: true})
    );
  await expect.element(input).toHaveFocus();
  await expect
    .element(screen.getByLabelText('Stored CSV'))
    .toHaveTextContent(SOURCE, {normalizeWhitespace: false});
  await userEvent.keyboard('{Enter}');
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe(SOURCE.replace('milo,10', 'milo,12'));
});

test('Export CSV keeps complete fields and ordering after allowed body line-ending normalization', async () => {
  const createUrl = vi.spyOn(URL, 'createObjectURL');
  onTestFinished(() => {
    createUrl.mockRestore();
  });
  const name = '🛰\r\n\n\rlabel';
  const value = 'stay\r\nraw\rand\nLF';
  const source = `"${name}",count\n"${value}",1`;
  const columns: DataSettings = {key: name, set: [], types: [{name, type: 'text'}]};
  const screen = await render(<Grid source={source} initialColumns={columns} />);
  await userEvent.dblClick(field(screen.container, 0, 1));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '2');
  await userEvent.keyboard('{Enter}');
  await userEvent.dblClick(field(screen.container, -1, 0));
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  await userEvent.dblClick(field(screen.container, 0, 0));
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  const edited = `"${name}",count\n"stay\nraw\nand\nLF",2`;
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
  await userEvent.click(screen.getByRole('button', {name: 'Actions for cell observations'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Export CSV'}));
  const file = createUrl.mock.calls[0]?.[0];
  if (!(file instanceof Blob)) {
    throw new Error('The grid did not create a CSV download.');
  }
  expect(readTableFile(await file.text(), 'observations.csv')).toEqual({
    records: [
      [name, 'count'],
      ['stay\nraw\nand\nLF', '2']
    ]
  });
  expect(screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
  expectNotebookRoundTrip(screen.getByLabelText('Stored CSV').element().textContent ?? '', columns);
});

test('Export CSV preserves a leading BOM header without changing current data or settings', async () => {
  const createUrl = vi.spyOn(URL, 'createObjectURL');
  onTestFinished(() => createUrl.mockRestore());
  const bomName = '\uFEFFname';
  const bomSource = `${bomName},note\r\nmilo,"one\rtwo\r\nthree\nfour"\r\nrigel,"comma,value"`;
  const bomColumns: DataSettings = {key: bomName, set: [], types: [{name: bomName, type: 'text'}]};
  const untouched = await render(<Grid source={bomSource} initialColumns={bomColumns} />);
  await userEvent.click(untouched.getByRole('button', {name: 'Actions for cell observations'}));
  await userEvent.click(untouched.getByRole('menuitem', {name: 'Export CSV'}));
  const bomFile = createUrl.mock.calls.at(-1)?.[0];
  if (!(bomFile instanceof Blob)) {
    throw new Error('The grid did not create a CSV download.');
  }
  expect(readTableFile(await bomFile.text(), 'observations.csv')).toEqual({
    records: [
      [bomName, 'note'],
      ['milo', 'one\rtwo\r\nthree\nfour'],
      ['rigel', 'comma,value']
    ]
  });
  expect(untouched.getByLabelText('Stored CSV').element().textContent).toBe(bomSource);
  expect(JSON.parse(untouched.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(
    bomColumns
  );
});

test('Export CSV keeps an empty grid empty rather than inventing an empty-name column', async () => {
  const createUrl = vi.spyOn(URL, 'createObjectURL');
  onTestFinished(() => createUrl.mockRestore());
  const screen = await render(<Grid source="" initialColumns={{key: undefined, set: [], types: []}} />);
  await userEvent.click(screen.getByRole('button', {name: 'Actions for cell observations'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Export CSV'}));
  const file = createUrl.mock.calls.at(-1)?.[0];
  if (!(file instanceof Blob)) {
    throw new Error('The grid did not create a CSV download.');
  }
  expect(parseCsv(await file.text()).records).toEqual([]);
  expect(screen.getByLabelText('Stored CSV').element().textContent).toBe('');
});

test('row and column menus perform real structural edits and return keyboard focus to the grid', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.click(field(screen.container, 0, 0));
  await userEvent.keyboard('{Shift>}{F10}{/Shift}');
  await userEvent.click(screen.getByRole('menuitem', {name: 'Insert row below'}));
  const added = 'name,count,checked\nmilo,10,yes\n,,\nVega,20,no';
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(added);
  expect(document.activeElement).toBe(field(screen.container, 0, 0));
  await userEvent.click(screen.getByRole('button', {name: 'Options for column count'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Insert column before'}));
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe('name,column2,count,checked\nmilo,,10,yes\n,,,\nVega,,20,no');
  await userEvent.click(screen.getByRole('button', {name: 'Options for column column2'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Delete column column2'}));
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(added);
  await userEvent.click(screen.getByRole('button', {name: 'Options for row 2'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Delete row 2', exact: true}));
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(SOURCE);
});

test('deleting the sole column keeps empty-grid undo reachable and restores metadata through redo', async () => {
  const source = 'value\n1\n2';
  const schema: Pick<DataSettings, 'set' | 'types'> = {set: [], types: [{name: 'value', type: 'number'}]};
  const columns: DataSettings = {key: undefined, ...schema};
  const emptySchema = {set: [], types: []};
  const screen = await render(<Grid source={source} initialColumns={columns} />);
  const storedSource = () => screen.getByLabelText('Stored CSV').element().textContent;
  const storedSchema = () => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '');
  const addColumn = screen.getByRole('button', {name: 'Add column', exact: true});
  await userEvent.click(screen.getByRole('button', {name: 'Options for column value'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Delete column value'}));
  await expect.poll(storedSource).toBe('');
  await expect.poll(storedSchema).toEqual(emptySchema);

  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
  await expect.element(addColumn).toHaveFocus();
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(storedSource).toBe(source);
  await expect.poll(storedSchema).toEqual(schema);
  await userEvent.click(field(screen.container, 0, 0));
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  await expect.poll(storedSource).toBe('');
  await expect.poll(storedSchema).toEqual(emptySchema);

  await userEvent.click(addColumn);
  await expect.poll(storedSource).toBe('column1');
  await expect.poll(storedSchema).toEqual(emptySchema);
  await userEvent.click(field(screen.container, -1, 0));
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(storedSource).toBe('');
  await expect.poll(storedSchema).toEqual(emptySchema);
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
  await expect.element(addColumn).toHaveFocus();
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(storedSource).toBe(source);
  await expect.poll(storedSchema).toEqual(schema);
});

test('empty field history resolves focus once without stealing later button redo focus', async () => {
  const columns: DataSettings = {key: undefined, set: [], types: []};
  const screen = await render(<Grid source="" initialColumns={columns} />);
  const addColumn = screen.getByRole('button', {name: 'Add column', exact: true});
  await userEvent.click(addColumn);
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe('column1');
  await expect.poll(() => document.activeElement).toBe(field(screen.container, -1, 0));
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe('');
  await expect.element(addColumn).toHaveFocus();
  await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe('column1');
  await expect.element(addColumn).toHaveFocus();
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
});

test('Vim history remains reachable from an empty grid control across undo and redo', async () => {
  const source = 'name\nmilo\nVega';
  const screen = await render(<Grid source={source} initialKeyBindings="vim" />);
  const storedSource = () => screen.getByLabelText('Stored CSV').element().textContent;
  const storedSchema = () => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '');
  const addColumn = screen.getByRole('button', {name: 'Add column', exact: true});
  await userEvent.click(screen.getByRole('button', {name: 'Options for column name'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Delete column name'}));
  await expect.poll(storedSource).toBe('');
  await expect.poll(storedSchema).toEqual({set: [], types: []});
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
  await expect.element(addColumn).toHaveFocus();
  await userEvent.keyboard('u');
  await expect.poll(storedSource).toBe(source);
  await expect.poll(storedSchema).toEqual(SETTINGS);
  await expect.element(addColumn).toHaveFocus();
  await userEvent.keyboard('{Control>}r{/Control}');
  await expect.poll(storedSource).toBe('');
  await expect.poll(storedSchema).toEqual({set: [], types: []});
});

test('grid history leaves outside focus and native draft undo with their actual owners', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  const edited = SOURCE.replace('milo,10', 'milo,15');
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Meta' : 'Control';
  const nativeUndo = `{${modifier}>}z{/${modifier}}`;
  await userEvent.dblClick(field(screen.container, 0, 1));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '15');
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  await userEvent.keyboard(nativeUndo);
  expect(screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);

  await userEvent.dblClick(field(screen.container, 0, 1));
  const input = screen.getByRole('textbox', {name: 'Value'});
  await userEvent.keyboard('{End}x');
  await expect.element(input).toHaveValue('15x');
  await userEvent.keyboard(nativeUndo);
  await expect.element(input).toHaveValue('15');
  expect(screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
  await expect.element(screen.getByRole('button', {name: 'Add column', exact: true})).toHaveFocus();
  await userEvent.keyboard(nativeUndo);
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(SOURCE);
});

test('real registry deferred focus preserves a later reveal when the grid attaches', async () => {
  const registry = createEditorRegistry();
  const from = SOURCE.indexOf('20');
  registry.focusOnLoad('observations');
  expect(registry.reveal('observations', {from, to: from + 2})).toBe('waiting');
  const screen = await render(
    <Grid source={SOURCE} onViewChange={view => registry.attach('observations', view)} />
  );
  const target = field(screen.container, 1, 1);
  await expect.poll(() => target.getAttribute('aria-selected')).toBe('true');
  await expect.poll(() => target.tabIndex).toBe(0);
  await expect.poll(() => document.activeElement).toBe(target);
  expect(field(screen.container, 0, 0).getAttribute('aria-selected')).toBe('false');
  expect(field(screen.container, 0, 0).tabIndex).toBe(-1);
  expect(Array.from(screen.container.querySelectorAll('[data-row][data-column][tabindex="0"]'))).toEqual([
    target
  ]);
  expect(screen.getByLabelText('Stored CSV').element().textContent).toBe(SOURCE);
  expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(SETTINGS);
  await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
  const rangeFocus = field(screen.container, 1, 0);
  expect(screen.container.querySelectorAll('[role="gridcell"][aria-selected="true"]')).toHaveLength(2);
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  registry.focusOnLoad('observations');
  await expect.poll(() => document.activeElement).toBe(rangeFocus);
  expect(target.getAttribute('aria-selected')).toBe('true');
  expect(screen.container.querySelectorAll('[role="gridcell"][aria-selected="true"]')).toHaveLength(2);
  expect(screen.getByLabelText('Stored CSV').element().textContent).toBe(SOURCE);
});

test('reverse attachment keeps a background grid selection quiet until that grid receives focus', async () => {
  const registry = createEditorRegistry();
  const source = 'name,count\n' + Array.from({length: 2000}, (_, index) => `row${index},${index}`).join('\n');
  const backgroundFrom = source.indexOf('row1500');
  const foregroundFrom = SOURCE.indexOf('20');
  registry.reveal('background', {from: backgroundFrom, to: backgroundFrom + 'row1500'.length});
  registry.reveal('foreground', {from: foregroundFrom, to: foregroundFrom + 2});
  const foreground = await render(
    <Grid source={SOURCE} onViewChange={view => registry.attach('foreground', view)} />
  );
  const foregroundRoot = page.elementLocator(foreground.container);
  const foregroundField = field(foreground.container, 1, 1);
  await expect.poll(() => document.activeElement).toBe(foregroundField);
  const pageTop = window.scrollY;
  const pageLeft = window.scrollX;
  const background = await render(
    <Grid source={source} onViewChange={view => registry.attach('background', view)} />
  );
  const backgroundRoot = page.elementLocator(background.container);
  const viewport = backgroundRoot.getByRole('grid').element().parentElement!;
  await expect.poll(() => field(background.container, 0, 0).tabIndex).toBe(-1);
  expect(document.activeElement).toBe(foregroundField);
  expect(viewport.scrollTop).toBe(0);
  expect(viewport.scrollLeft).toBe(0);
  expect(window.scrollY).toBe(pageTop);
  expect(window.scrollX).toBe(pageLeft);
  expect(background.container.querySelector('[data-row="1500"][data-column="0"]')).toBeNull();
  expect(backgroundRoot.getByLabelText('Stored CSV').element().textContent).toBe(source);
  expect(JSON.parse(backgroundRoot.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(
    SETTINGS
  );
  registry.focusOnLoad('background');
  await vi.waitFor(() => expect(document.activeElement).toBe(field(background.container, 1500, 0)));
  expect(field(background.container, 1500, 0).getAttribute('aria-selected')).toBe('true');
  expect(viewport.scrollTop).toBeGreaterThan(0);
  expect(foregroundRoot.getByLabelText('Stored CSV').element().textContent).toBe(SOURCE);
});

test('a quiet selection retires an older pending grid focus before another view takes focus', async () => {
  const registry = createEditorRegistry();
  const source = 'name,count\n' + Array.from({length: 2000}, (_, index) => `row${index},${index}`).join('\n');
  const background = await render(
    <Grid source={source} onViewChange={view => registry.attach('background', view)} />
  );
  const foreground = await render(
    <Grid source={SOURCE} onViewChange={view => registry.attach('foreground', view)} />
  );
  const backgroundRoot = page.elementLocator(background.container);
  const foregroundRoot = page.elementLocator(foreground.container);
  const backgroundView = registry.find('background')!;
  const farFrom = source.indexOf('row1500');
  const nearFrom = source.indexOf('row2,');
  const foregroundFrom = SOURCE.indexOf('20');
  backgroundView.reveal({from: farFrom, to: farFrom + 'row1500'.length}, 'focus');
  backgroundView.reveal({from: nearFrom, to: nearFrom + 'row2'.length}, 'select');
  registry.reveal('foreground', {from: foregroundFrom, to: foregroundFrom + 2});
  const pageTop = window.scrollY;
  const pageLeft = window.scrollX;
  await expect.poll(() => field(background.container, 2, 0).getAttribute('aria-selected')).toBe('true');
  await expect.poll(() => document.activeElement).toBe(field(foreground.container, 1, 1));
  const viewport = backgroundRoot.getByRole('grid').element().parentElement!;
  expect(viewport.scrollTop).toBe(0);
  expect(viewport.scrollLeft).toBe(0);
  expect(window.scrollY).toBe(pageTop);
  expect(window.scrollX).toBe(pageLeft);
  expect(background.container.querySelector('[data-row="1500"][data-column="0"]')).toBeNull();
  expect(backgroundRoot.getByLabelText('Stored CSV').element().textContent).toBe(source);
  expect(JSON.parse(backgroundRoot.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(
    SETTINGS
  );
  registry.focusOnLoad('background');
  await expect.poll(() => document.activeElement).toBe(field(background.container, 2, 0));
  expect(foregroundRoot.getByLabelText('Stored CSV').element().textContent).toBe(SOURCE);
});

test('refused ragged or ambiguous imports retain source, schema and undo history without losing fields', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  await userEvent.dblClick(field(screen.container, 0, 1));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '15');
  await userEvent.keyboard('{Enter}');
  const edited = SOURCE.replace('milo,10', 'milo,15');
  const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  await userEvent.upload(input, new File(['name,count\nmilo'], 'short.csv'));
  await expect.element(screen.getByRole('alert')).toBeVisible();
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  await userEvent.upload(input, new File(['name\tnote\nmilo\t"one\nline"\textra'], 'long.tsv'));
  await expect.element(screen.getByRole('alert')).toBeVisible();
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  await userEvent.upload(input, new File(['"name",name\nmilo,other'], 'duplicate.csv'));
  await expect.element(screen.getByRole('alert')).toBeVisible();
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  await userEvent.upload(input, new File(['__proto__,"__proto__"\na,b'], 'prototype.csv'));
  await expect.element(screen.getByRole('alert')).toBeVisible();
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
  await expect
    .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
    .toEqual(SETTINGS);
  await userEvent.click(screen.getByRole('button', {name: 'Dismiss'}));
  await userEvent.click(field(screen.container, 0, 1));
  await userEvent.keyboard('{Control>}z{/Control}');
  await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(SOURCE);
});

test('touch selects a field first and a second tap opens its actual native input', async () => {
  const screen = await render(<Grid source={SOURCE} />);
  const value = field(screen.container, 0, 1);
  value.dispatchEvent(
    new PointerEvent('pointerdown', {pointerType: 'touch', pointerId: 1, isPrimary: true, bubbles: true})
  );
  value.dispatchEvent(new MouseEvent('click', {bubbles: true}));
  await expect.poll(() => document.activeElement).toBe(value);
  value.dispatchEvent(
    new PointerEvent('pointerdown', {pointerType: 'touch', pointerId: 1, isPrimary: true, bubbles: true})
  );
  value.dispatchEvent(new MouseEvent('click', {bubbles: true}));
  await expect.element(screen.getByRole('textbox', {name: 'Value'})).toHaveFocus();
  await expect.element(screen.getByRole('textbox', {name: 'Value'})).toHaveValue('10');
});

test.each(['\n', '\r', '\r\n'])(
  'an untouched %j value keeps its complete content without consuming an undo step',
  async lineBreak => {
    const source = `name,note,count\nmilo,"one${lineBreak}two",1`;
    const edited = 'name,note,count\nmilo,"one\ntwo",2';
    const screen = await render(<Grid source={source} />);
    await userEvent.dblClick(field(screen.container, 0, 1));
    await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
    await userEvent.dblClick(field(screen.container, 0, 2));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '2');
    await userEvent.keyboard('{Enter}');
    await userEvent.dblClick(field(screen.container, 0, 1));
    await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
    await userEvent.click(field(screen.container, 0, 1));
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect
      .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
      .toBe('name,note,count\nmilo,"one\ntwo",1');
  }
);

test.each(['\n', '\r', '\r\n'])(
  'an untouched %j header retains its raw name and settings',
  async lineBreak => {
    const name = `note${lineBreak}label`;
    const source = `"${name}",count\nmilo,1`;
    const columns: DataSettings = {key: name, set: [], types: [{name, type: 'text'}]};
    const screen = await render(<Grid source={source} initialColumns={columns} />);
    await userEvent.dblClick(field(screen.container, 0, 1));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '2');
    await userEvent.keyboard('{Enter}');
    await userEvent.dblClick(field(screen.container, -1, 0));
    await expect.element(screen.getByRole('textbox', {name: 'Value'})).toHaveFocus();
    await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
    await expect
      .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
      .toBe(`"${name}",count\nmilo,2`);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
    await userEvent.click(field(screen.container, 0, 0));
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(source);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
  }
);

test.each(['\n', '\r', '\r\n'])(
  'editing a %j header retains other names, complete field content and atomic settings',
  async lineBreak => {
    const name = `🛰${lineBreak}label`;
    const siblingName = '🛰\r\n\n\rsibling';
    const siblingValue = 'raw\rvalue\r\nand\nLF';
    const source = `"${name}","${siblingName}",count\nmilo,"${siblingValue}",1\nrigel,stable,2`;
    const columns: DataSettings = {
      key: name,
      set: [siblingName],
      types: [
        {name, type: 'text'},
        {name: siblingName, type: 'text'}
      ]
    };
    const screen = await render(<Grid source={source} initialColumns={columns} />);
    await userEvent.dblClick(field(screen.container, -1, 0));
    const input = screen.getByRole('textbox', {name: 'Value'}).element();
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('The header editor must expose native caret selection.');
    }
    input.setSelectionRange(0, 0);
    await userEvent.keyboard('x');
    await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
    const editedName = 'x🛰\nlabel';
    const edited = `"${editedName}","${siblingName}",count\nmilo,"raw\nvalue\nand\nLF",1\nrigel,stable,2`;
    const restored = `"${name}","${siblingName}",count\nmilo,"raw\nvalue\nand\nLF",1\nrigel,stable,2`;
    const editedColumns: DataSettings = {
      ...columns,
      key: editedName,
      types: [
        {name: editedName, type: 'text'},
        {name: siblingName, type: 'text'}
      ]
    };
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(
      editedColumns
    );
    await userEvent.click(field(screen.container, 0, 0));
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(restored);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(
      editedColumns
    );
  }
);

test.each(['\n', '\r', '\r\n'])(
  'editing a %j value retains header names and all field content with LF body line breaks',
  async lineBreak => {
    const name = 'raw\r\nheader';
    const sibling = 'stay\r\nraw\rand\nLF';
    const source = `"${name}",note,count\n"🛰${lineBreak}value","${sibling}",1`;
    const columns: DataSettings = {key: name, set: ['note'], types: [{name, type: 'text'}]};
    const screen = await render(<Grid source={source} initialColumns={columns} />);
    await userEvent.dblClick(field(screen.container, 0, 0));
    const input = screen.getByRole('textbox', {name: 'Value'}).element();
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('The value editor must expose native caret selection.');
    }
    input.setSelectionRange(0, 0);
    await userEvent.keyboard('x');
    await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
    const edited = `"${name}",note,count\n"x🛰\nvalue","stay\nraw\nand\nLF",1`;
    const restored = `"${name}",note,count\n"🛰\nvalue","stay\nraw\nand\nLF",1`;
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
    await userEvent.click(field(screen.container, 0, 0));
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(restored);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(columns);
  }
);

test('an active draft survives scrolling out of and back into the virtual window without rendering the intervening rows', async () => {
  const source =
    'name,note\n' + Array.from({length: 2000}, (_, index) => `row${index},before${index}`).join('\n');
  const screen = await render(<Grid source={source} />);
  await userEvent.dblClick(field(screen.container, 0, 1));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), 'retained draft');
  const viewport = screen.getByRole('grid').element().parentElement!;
  viewport.scrollTop = viewport.scrollHeight;
  viewport.dispatchEvent(new Event('scroll'));
  await expect
    .poll(() => screen.container.querySelector('[data-row="1999"][data-column="1"]'))
    .not.toBeNull();
  expect(screen.container.querySelector('[data-row="1000"][data-column="1"]')).toBeNull();
  viewport.scrollTop = 0;
  viewport.dispatchEvent(new Event('scroll'));
  await expect.element(screen.getByRole('textbox', {name: 'Value'})).toHaveValue('retained draft');
  await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
  await expect
    .poll(() => screen.getByLabelText('Stored CSV').element().textContent)
    .toBe(source.replace('row0,before0', 'row0,retained draft'));
});

test.each(['delete-column', 'replace-file', 'undo-growth'])(
  'selection operations use the visible surviving field after %s',
  async shrink => {
    const smaller = 'name,b\nmilo,2';
    const initial = shrink === 'undo-growth' ? smaller : 'name,b,c\nmilo,2,3';
    const screen = await render(<Grid source={initial} />);
    if (shrink === 'undo-growth') {
      await userEvent.click(field(screen.container, 0, 1));
      field(screen.container, 0, 1).dispatchEvent(
        new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: clipboard('9\t3')
        })
      );
      await expect
        .poll(() => screen.container.querySelector('[data-row="0"][data-column="2"]'))
        .not.toBeNull();
    }
    await userEvent.click(field(screen.container, 0, 2));
    if (shrink === 'delete-column') {
      await userEvent.click(screen.getByRole('button', {name: 'Options for column c'}));
      await userEvent.click(screen.getByRole('menuitem', {name: 'Delete column c'}));
    } else if (shrink === 'replace-file') {
      const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
      await userEvent.upload(input, new File([smaller], 'smaller.csv', {type: 'text/csv'}));
      await userEvent.click(screen.getByRole('button', {name: 'Replace the table'}));
    } else {
      await userEvent.keyboard('{Control>}z{/Control}');
    }
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(smaller);
    const surviving = field(screen.container, 0, 1);
    expect(surviving.tabIndex).toBe(0);
    surviving.focus();
    const copied = clipboard('');
    surviving.dispatchEvent(
      new ClipboardEvent('copy', {bubbles: true, cancelable: true, clipboardData: copied})
    );
    expect(copied.getData('text/plain')).toBe('2');
    const cut = clipboard('');
    surviving.dispatchEvent(new ClipboardEvent('cut', {bubbles: true, cancelable: true, clipboardData: cut}));
    expect(cut.getData('text/plain')).toBe('2');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe('name,b\nmilo,');
    await userEvent.keyboard('{Control>}z{/Control}');
    await userEvent.keyboard('{Delete}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe('name,b\nmilo,');
    field(screen.container, 0, 1).dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: clipboard('9')
      })
    );
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe('name,b\nmilo,9');
  }
);

test.each(['pending', 'cancel', 'replace', 'append'])(
  'a superseded file cannot replace or resurrect the latest %s import',
  async action => {
    const source = 'name,count\nmilo,10\nVega,20';
    const edited = 'name,count\nmilo,15\nVega,20';
    const older = createDeferred<string>();
    const newer = createDeferred<string>();
    const reads = vi.spyOn(File.prototype, 'text').mockImplementation(function (this: File) {
      if (this.name === 'older.csv') {
        return older.promise;
      }
      if (this.name === 'newer.csv') {
        return newer.promise;
      }
      throw new Error(`Unexpected file read in the import-order regression: ${this.name}`);
    });
    onTestFinished(() => {
      older.resolve('name,count\nolder,1');
      newer.resolve('name,count\nnewer,99');
      reads.mockRestore();
    });
    const screen = await render(<Grid source={source} />);
    await userEvent.dblClick(field(screen.container, 0, 1));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '15');
    await userEvent.keyboard('{Enter}');
    const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File(['name,count\nolder,1'], 'older.csv', {type: 'text/csv'}));
    await userEvent.upload(input, new File(['name,count\nnewer,99'], 'newer.csv', {type: 'text/csv'}));
    newer.resolve('name,count\nnewer,99');
    await expect.element(screen.getByRole('group', {name: 'Import newer.csv'})).toBeVisible();
    if (action === 'cancel') {
      await userEvent.click(screen.getByRole('button', {name: 'Cancel', exact: true}));
    } else if (action === 'replace') {
      await userEvent.click(screen.getByRole('button', {name: 'Replace the table'}));
    } else if (action === 'append') {
      await userEvent.click(screen.getByRole('button', {name: 'Add its rows'}));
    }
    older.resolve('name,count\nolder,1');
    await older.promise;
    await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
    await expect.element(screen.getByRole('group', {name: 'Import older.csv'})).not.toBeInTheDocument();
    const expected = action === 'replace' ? 'name,count\nnewer,99' : edited;
    const accepted = action === 'append' ? `${edited}\nnewer,99` : expected;
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(accepted);
    if (action === 'pending') {
      await expect.element(screen.getByRole('group', {name: 'Import newer.csv'})).toBeVisible();
      await userEvent.click(screen.getByRole('button', {name: 'Cancel', exact: true}));
    }
    await expect
      .poll(() => JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? ''))
      .toEqual(SETTINGS);
    await userEvent.click(field(screen.container, 0, 1));
    await userEvent.keyboard('{Control>}z{/Control}');
    const previous = action === 'replace' || action === 'append' ? edited : source;
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(previous);
  }
);

test.each(['current', 'superseded'])(
  'a rejected %s file read preserves the complete document and its previous undo step',
  async ownership => {
    const rejected = createDeferred<string>();
    const newer = createDeferred<string>();
    const reads = vi.spyOn(File.prototype, 'text').mockImplementation(function (this: File) {
      if (this.name === 'unreadable.csv') {
        return rejected.promise;
      }
      if (this.name === 'newer.csv') {
        return newer.promise;
      }
      throw new Error(`Unexpected file in the read-rejection regression: ${this.name}`);
    });
    onTestFinished(() => {
      rejected.resolve('');
      newer.resolve('name,count\nnewer,99');
      reads.mockRestore();
    });
    const screen = await render(<Grid source={SOURCE} />);
    await userEvent.dblClick(field(screen.container, 0, 1));
    await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), '15');
    await userEvent.keyboard('{Enter}');
    const edited = SOURCE.replace('milo,10', 'milo,15');
    const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await userEvent.upload(input, new File([''], 'unreadable.csv', {type: 'text/csv'}));
    if (ownership === 'superseded') {
      await userEvent.upload(input, new File(['name,count\nnewer,99'], 'newer.csv', {type: 'text/csv'}));
      newer.resolve('name,count\nnewer,99');
      await expect.element(screen.getByRole('group', {name: 'Import newer.csv'})).toBeVisible();
    }
    rejected.reject(new Error('The selected file could not be read.'));
    await Promise.allSettled([rejected.promise]);
    await userEvent.click(screen.getByRole('button', {name: 'Elsewhere'}));
    if (ownership === 'current') {
      await expect.element(screen.getByRole('alert')).toBeVisible();
      await userEvent.click(screen.getByRole('button', {name: 'Dismiss'}));
    } else {
      await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
      await expect.element(screen.getByRole('group', {name: 'Import newer.csv'})).toBeVisible();
      await userEvent.click(screen.getByRole('button', {name: 'Cancel', exact: true}));
    }
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(edited);
    expect(JSON.parse(screen.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(SETTINGS);
    await userEvent.click(field(screen.container, 0, 1));
    await userEvent.keyboard('{Control>}z{/Control}');
    await expect.poll(() => screen.getByLabelText('Stored CSV').element().textContent).toBe(SOURCE);
  }
);

test('a retired file read can reject without leaking an error or changing a later grid', async () => {
  const rejected = createDeferred<string>();
  const reads = vi.spyOn(File.prototype, 'text').mockImplementation(() => rejected.promise);
  onTestFinished(() => {
    rejected.resolve('');
    reads.mockRestore();
  });
  const onViewChange = vi.fn<(view: CellSourceView | undefined) => void>();
  const retired = await render(<Grid source={SOURCE} onViewChange={onViewChange} />);
  await userEvent.dblClick(field(retired.container, 0, 1));
  await userEvent.fill(retired.getByRole('textbox', {name: 'Value'}), '15');
  await userEvent.keyboard('{Enter}');
  await expect
    .poll(() => retired.getByLabelText('Stored CSV').element().textContent)
    .toBe(SOURCE.replace('milo,10', 'milo,15'));
  expect(JSON.parse(retired.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(SETTINGS);
  await userEvent.upload(
    retired.container.querySelector<HTMLInputElement>('input[type="file"]')!,
    new File([''], 'retired.csv', {type: 'text/csv'})
  );
  await retired.unmount();
  expect(onViewChange).toHaveBeenLastCalledWith(undefined);
  const callbacksAtRetirement = onViewChange.mock.calls.length;
  rejected.reject(new Error('The retired file could not be read.'));
  await Promise.allSettled([rejected.promise]);
  const survivor = await render(<Grid source={SOURCE} />);
  await userEvent.click(survivor.getByRole('button', {name: 'Elsewhere'}));
  await expect.element(survivor.getByRole('alert')).not.toBeInTheDocument();
  expect(survivor.getByLabelText('Stored CSV').element().textContent).toBe(SOURCE);
  expect(JSON.parse(survivor.getByLabelText('Stored schema').element().textContent ?? '')).toEqual(SETTINGS);
  expect(onViewChange).toHaveBeenCalledTimes(callbacksAtRetirement);
});

function expectNotebookRoundTrip(source: string, columns: DataSettings): void {
  const opened = readNotebookFile(
    '---\ntyperion: 1\ntitle: Grid publication\nsummary: ""\n---\n\n```csv {#observations}\nname,note\nmilo,value\n```\n'
  ).notebook;
  const initial = opened?.cells[0];
  if (opened === undefined || initial?.language !== 'data') {
    throw new Error('The publication fixture must open a data cell.');
  }
  const cell = {...initial, ...columns, source};
  const saved = writeNotebookFile({...opened, cells: [cell]});
  const reopened = readNotebookFile(saved);
  expect(reopened.problems).toEqual([]);
  expect(reopened.notebook?.cells).toEqual([cell]);
}

function Grid({
  source,
  initialColumns = SETTINGS,
  initialKeyBindings,
  onViewChange
}: {
  readonly source: string;
  readonly initialColumns?: DataSettings;
  readonly initialKeyBindings?: KeyBindings;
  readonly onViewChange?: (view: CellSourceView | undefined) => void;
}) {
  const [store] = useState(() => {
    const store = createEditorStore();
    if (initialKeyBindings !== undefined) {
      store.dispatch(keyBindingsChanged(initialKeyBindings));
    }
    return store;
  });
  const [snapshot, setSnapshot] = useState({source, columns: initialColumns});
  const [runs, setRuns] = useState(0);
  const [dataActions, setDataActions] = useState<DataGridActions | undefined>(undefined);
  return (
    <Provider store={store}>
      <main>
        <h1>Observations</h1>
        <CellMenu
          cellName="observations"
          actions={ACTIONS}
          dataActions={dataActions ?? 'loading'}
          notebookExports={undefined}
        />
        <DataGrid
          cellName="observations"
          {...snapshot}
          onChange={(nextSource, columns) => setSnapshot({source: nextSource, columns})}
          onViewChange={onViewChange ?? (() => undefined)}
          onRun={() => setRuns(current => current + 1)}
          onActionsChange={setDataActions}
        />
        <output aria-label="Stored CSV">{snapshot.source}</output>
        <output aria-label="Stored schema">{JSON.stringify(snapshot.columns)}</output>
        <output aria-label="Run requests">{runs}</output>
        <button type="button">Elsewhere</button>
      </main>
    </Provider>
  );
}

function field(container: HTMLElement, row: number, column: number): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`);
  if (found === null) {
    throw new Error(`Grid field ${row}:${column} is not rendered.`);
  }
  return found;
}

function clipboard(text: string): DataTransfer {
  const data = new DataTransfer();
  data.setData('text/plain', text);
  return data;
}
