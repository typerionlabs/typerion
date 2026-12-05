import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {renderRunnablePage} from '#/runtimePage.fixture.tsx';

/*
 * Constants.
 */

/** `config` shares two values, `use` reads one, and `more` is where completions are typed. */
const NOTEBOOK = `---
typerion: 1
title: 'Speeds'
summary: ''
---

\`\`\`ts {#config}
/** How fast, in metres a second. */
export const speed = 3;
export const unit = 'm/s';
\`\`\`

\`\`\`ts {#use}
import {speed} from 'cell:config';

export const doubled = speed * 2;
\`\`\`

\`\`\`ts {#more}
export const more = 1;
\`\`\`
`;

const PYTHON_SOURCE = `def 面积(width: float, height: float) -> float:
    """Compute a rectangle area."""
    return width * height

dimensions = {"width": 2, "height": 3}
面积(dimensions["width"], dimensions["height"])`;

const PYTHON_NOTEBOOK = `---
typerion: 1
title: 'Local Python'
summary: ''
---

\`\`\`py {#geometry}
${PYTHON_SOURCE}
\`\`\`
`;

const LUA_NOTEBOOK = `---
typerion: 1
title: 'Lua values'
summary: ''
---

\`\`\`lua {#stats}
return {total = 3}
\`\`\`

\`\`\`lua {#reader}
local stats = require("cell.stats")
return {result = stats.total}
\`\`\`

\`\`\`lua {#quoted}
local stats = require("cell.stats")
return {result = stats["total"]}
\`\`\`
`;

/** A TypeScript cell's rows, which two queries read as a table. */
const SQL_NOTEBOOK = `---
typerion: 1
title: 'Distances'
summary: ''
---

\`\`\`ts {#planets}
export const distances = [{planet: 'Mars', au: 1.52}];
\`\`\`

\`\`\`sql {#farthest columns="planet:text"}
select planet from cell.planets.distances where planet <> 'distances'
\`\`\`

\`\`\`sql {#nearest columns="au:number"}
select au from cell.planets.distances
\`\`\`
`;

/** The checker's first answer waits for its worker and TypeScript's own declarations to load. */
const CHECKER_TIMEOUT_MS = 30_000;

const TEST_TIMEOUT_MS = 60_000;

const PHONE_WIDTH = 390;

const PHONE_HEIGHT = 844;

const HOVER_DOCS = '.cm-tooltip-hover .cm-typerion-docs';
const HOVER_TIMEOUT_MS = 10_000;
const COLD_HOVER_MIN_MS = 190;
const WARM_HOVER_MAX_MS = 150;
const PASSING_POINTER_MS = 50;
const HOVER_ANSWERED_MS = 2000;
const OUTSIDE_CODE_POSITION = {x: 5, y: 5};

/*
 * Tests.
 */

test(
  'hovering a name shows its type and docs within the phone and keeps the next hover warm',
  {tags: ['@timing'], timeout: TEST_TIMEOUT_MS},
  async () => {
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    await openNotebook();
    await coolPointerHover();

    const word = await findWord('use', 'speed', 'last');
    const readCold = armHoverWatch('const speed: 3');
    await userEvent.hover(word.line, {position: word.position});
    const coldMs = await vi.waitFor(readCold, {timeout: HOVER_TIMEOUT_MS});

    const tooltip = await findTooltip('.cm-tooltip-hover');
    expect(tooltip.textContent).toContain('const speed: 3');
    expect(tooltip.textContent).toContain('How fast, in metres a second.');
    const box = tooltip.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(PHONE_WIDTH);
    expect(coldMs).toBeGreaterThanOrEqual(COLD_HOVER_MIN_MS);

    const next = await findWord('config', 'unit', 'last');
    const readWarm = armHoverWatch('const unit:');
    await userEvent.hover(next.line, {position: next.position});
    const warmMs = await vi.waitFor(readWarm, {timeout: HOVER_TIMEOUT_MS});
    expect((await findTooltip(HOVER_DOCS)).textContent).toContain('m/s');
    expect(warmMs).toBeLessThan(coldMs);
    expect(warmMs).toBeLessThan(WARM_HOVER_MAX_MS);
    console.info('HOVER_TIMINGS', JSON.stringify({coldMs, warmMs}));
  }
);

test(
  'a word crossed on the way out stays closed, but resting on it opens its hover',
  async () => {
    await openNotebook();
    await coolPointerHover();
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const word = await findWord('use', 'speed', 'last');
    await userEvent.hover(word.line, {position: word.position});
    await vi.advanceTimersByTimeAsync(PASSING_POINTER_MS);
    await userEvent.hover(document.body, {position: OUTSIDE_CODE_POSITION});
    await vi.advanceTimersByTimeAsync(HOVER_ANSWERED_MS);
    expect(document.querySelector(HOVER_DOCS)).toBeNull();
    vi.useRealTimers();

    await userEvent.hover(word.line, {position: word.position});
    await expect
      .poll(() => document.querySelector(HOVER_DOCS)?.textContent, {timeout: HOVER_TIMEOUT_MS})
      .toContain('const speed: 3');
  },
  TEST_TIMEOUT_MS
);

test(
  'a completion from a cell above imports it on accept',
  async () => {
    await openNotebook();
    await typeAtEnd('more', '\nconsole.log(uni');

    const unit = await vi.waitFor(() => {
      const option = [...document.querySelectorAll('.cm-tooltip-autocomplete [role="option"]')].find(
        candidate => candidate.querySelector('.cm-completionLabel')?.textContent === 'unit'
      );
      expect(option?.querySelector('.cm-completionDetail')?.textContent).toBe('cell:config');
      return option!;
    });
    await userEvent.click(unit);

    await vi.waitFor(() =>
      expect(readSource('more')).toBe(
        "import {unit} from 'cell:config';\n\nexport const more = 1;\nconsole.log(unit)"
      )
    );
  },
  TEST_TIMEOUT_MS
);

test(
  "signature help opens on a call's paren and marks the parameter being typed",
  async () => {
    await openNotebook();
    await typeAtEnd('more', '\nMath.pow(2, ');

    await findTooltip('.cm-typerion-signature');
    await vi.waitFor(() => {
      expect(readSignatureHelp()?.textContent).toContain('pow(x: number, y: number): number');
      expect(readActiveParameter()).toBe('y: number');
    });
  },
  TEST_TIMEOUT_MS
);

test(
  'F12 on a name shows its definition in the cell that writes it, selected and focused',
  async () => {
    await openNotebook();
    await placeCursor(await findWord('use', 'speed', 'last'));

    await userEvent.keyboard('{F12}');

    const config = findEditor('config');
    await vi.waitFor(() => expect(document.activeElement).toBe(config));
    expect(document.getSelection()?.toString()).toBe('speed');
  },
  TEST_TIMEOUT_MS
);

test(
  'F2 renames a name in every cell that uses it, and a reserved word is refused in the field',
  async () => {
    await openNotebook();
    await placeCursor(await findWord('use', 'speed', 'last'));

    await userEvent.keyboard('{F2}');
    const field = await vi.waitFor(() => {
      const found = document.querySelector<HTMLInputElement>('.cm-typerion-rename input');
      expect(found).toBe(document.activeElement);
      return found!;
    });
    await userEvent.fill(field, 'class');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => field.getAttribute('aria-invalid')).toBe('true');
    const refusal = document.getElementById(field.getAttribute('aria-describedby') ?? '');
    expect(refusal?.textContent).toMatch(/class/);
    expect(refusal?.hasAttribute('role')).toBe(false);

    await userEvent.fill(field, 'pace');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => readSource('config')).toContain('export const pace = 3;');
    expect(readSource('use')).toBe("import {pace} from 'cell:config';\n\nexport const doubled = pace * 2;");
    expect(document.activeElement).toBe(findEditor('use'));
  },
  TEST_TIMEOUT_MS
);

test(
  'Shift-F12 lists the uses of a name across cells, and picking one goes there',
  async () => {
    await openNotebook();
    await placeCursor(await findWord('config', 'speed', 'first'));

    await userEvent.keyboard('{Shift>}{F12}{/Shift}');

    // The list is drawn afresh once the checker answers.
    await expect
      .poll(() => document.querySelector('.cm-typerion-references')?.textContent)
      .toContain('3 references to speed');
    const list = document.querySelector('.cm-typerion-references')!;
    const entries = [...list.querySelectorAll('button')].map(button => button.getAttribute('aria-label'));
    expect(entries).toEqual([
      'config, line 2: export const speed = 3;',
      "use, line 1: import {speed} from 'cell:config';",
      'use, line 3: export const doubled = speed * 2;'
    ]);
    await vi.waitFor(() => expect(document.activeElement?.closest('.cm-typerion-references')).not.toBeNull());
    expect(list.getAttribute('aria-label')).toBe('3 references to speed');

    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');

    await vi.waitFor(() => expect(document.activeElement).toBe(findEditor('use')));
    expect(document.querySelector('.cm-typerion-references')).toBeNull();
  },
  TEST_TIMEOUT_MS
);

test(
  "hovering a query's table says which cell makes it, with the checker's type for its rows",
  async () => {
    await openSqlNotebook();
    await coolPointerHover();
    const word = await findWord('farthest', 'distances', 'first');
    await userEvent.hover(word.line, {position: word.position});

    const tooltip = await findTooltip(HOVER_DOCS);
    expect(tooltip.textContent).toContain('A table from TypeScript cell planets.');
    expect(tooltip.textContent).toContain('au: number');
  },
  TEST_TIMEOUT_MS
);

test(
  'F12 in a query goes to where its cell makes the table, selected and focused',
  async () => {
    await openSqlNotebook();
    await placeCursor(await findWord('farthest', 'distances', 'first'));

    await userEvent.keyboard('{F12}');

    await vi.waitFor(() => expect(document.activeElement).toBe(findEditor('planets')));
    expect(document.getSelection()?.toString()).toBe('distances');
  },
  TEST_TIMEOUT_MS
);

test(
  'F2 in a query renames the table where its cell makes it and in every query, and refuses a string',
  async () => {
    await openSqlNotebook();
    // The quote after it marks the word inside the string, not the table's name.
    await placeCursor(await findWord('farthest', "distances'", 'first'));
    await userEvent.keyboard('{F2}');
    const quoted = await vi.waitFor(() => {
      const found = document.querySelector<HTMLInputElement>('.cm-typerion-rename input');
      expect(found).toBe(document.activeElement);
      return found!;
    });
    await userEvent.fill(quoted, 'gaps');
    await userEvent.keyboard('{Enter}');
    await vi.waitFor(() => expect(quoted.getAttribute('aria-invalid')).toBe('true'));
    expect(document.getElementById(quoted.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'There’s no table or column to rename here.'
    );
    await userEvent.keyboard('{Escape}');

    await placeCursor(await findWord('farthest', 'distances', 'first'));
    await userEvent.keyboard('{F2}');
    const field = await vi.waitFor(() => {
      const found = page.getByRole('textbox', {name: 'Rename distances to'}).element();
      expect(found).toBe(document.activeElement);
      return found as HTMLInputElement;
    });
    await userEvent.fill(field, 'gaps');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => readSource('planets')).toContain('export const gaps = ');
    expect(readSource('farthest')).toBe("select planet from cell.planets.gaps where planet <> 'distances'");
    expect(readSource('nearest')).toBe('select au from cell.planets.gaps');
  },
  TEST_TIMEOUT_MS
);

test(
  "Shift-F12 in a query lists the table's uses in its cell and in every query",
  async () => {
    await openSqlNotebook();
    await placeCursor(await findWord('nearest', 'distances', 'first'));

    await userEvent.keyboard('{Shift>}{F12}{/Shift}');

    const list = await vi.waitFor(
      () => {
        const found = document.querySelector('.cm-typerion-references');
        expect(found?.getAttribute('aria-label')).toBe('3 references to distances');
        return found!;
      },
      {timeout: CHECKER_TIMEOUT_MS}
    );
    expect([...list.querySelectorAll('button')].map(button => button.getAttribute('aria-label'))).toEqual([
      "planets, line 1: export const distances = [{planet: 'Mars', au: 1.52}];",
      "farthest, line 1: select planet from cell.planets.distances where planet <> 'distances'",
      'nearest, line 1: select au from cell.planets.distances'
    ]);
  },
  TEST_TIMEOUT_MS
);

test(
  'hovering a private Python function shows its authored types and docstring without __all__',
  async () => {
    await openPythonNotebook();
    const word = await findWord('geometry', '面积', 'last');
    await userEvent.hover(word.line, {position: word.position});

    const tooltip = await findTooltip('.cm-tooltip-hover');
    expect(tooltip.textContent).toContain('面积');
    expect(tooltip.textContent).toContain('width: float');
    expect(tooltip.textContent).toContain('height: float');
    expect(tooltip.textContent).toContain('-> float');
    expect(tooltip.textContent).toContain('Compute a rectangle area.');
  },
  TEST_TIMEOUT_MS
);

test(
  'accepting a documented native Python completion preserves the authored dictionary and adds no import',
  async () => {
    await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
    await openPythonNotebook();
    await typeAtEnd('geometry', '\nresult = {{"area": 面');

    let area = await vi.waitFor(
      () => {
        const option = [...document.querySelectorAll('.cm-tooltip-autocomplete [role="option"]')].find(
          candidate => candidate.querySelector('.cm-completionLabel')?.textContent === '面积'
        );
        expect(option).toBeDefined();
        return option!;
      },
      {timeout: CHECKER_TIMEOUT_MS}
    );
    const details = await findTooltip('.cm-completionInfo');
    await vi.waitFor(
      () => {
        expect(details.textContent).toContain('width: float');
        expect(details.textContent).toContain('height: float');
        expect(details.textContent).toContain('Compute a rectangle area.');
      },
      {timeout: CHECKER_TIMEOUT_MS}
    );
    await vi.waitFor(() => expect(details.className).toMatch(/cm-completionInfo-(?:left|right)/));
    const bounds = details.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(PHONE_WIDTH);
    const docs = details.querySelector<HTMLElement>('.cm-typerion-docs');
    if (docs === null) {
      throw new Error('The completion must show its documentation region.');
    }
    docs.focus();
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(document.querySelector('.cm-tooltip-autocomplete')).toBeNull());
    expect(document.activeElement).toBe(findEditor('geometry'));
    await userEvent.keyboard('{Control>} {/Control}');
    area = await vi.waitFor(
      () => {
        const option = [...document.querySelectorAll('.cm-tooltip-autocomplete [role="option"]')].find(
          candidate => candidate.querySelector('.cm-completionLabel')?.textContent === '面积'
        );
        expect(option).toBeDefined();
        return option!;
      },
      {timeout: CHECKER_TIMEOUT_MS}
    );
    await userEvent.click(area);

    await vi.waitFor(() => expect(readSource('geometry')).toBe(`${PYTHON_SOURCE}\nresult = {"area": 面积}`));
  },
  TEST_TIMEOUT_MS
);

test(
  'a local typed Python call highlights its second parameter and shows its docstring without __all__',
  async () => {
    await openPythonNotebook();
    await typeAtEnd('geometry', '\n面积(2, ');

    await findTooltip('.cm-typerion-signature');
    await vi.waitFor(() => {
      expect(readSignatureHelp()?.textContent).toContain('Compute a rectangle area.');
      expect(readActiveParameter()).toBe('height: float');
    });
  },
  TEST_TIMEOUT_MS
);

test(
  'Lua completes a member before a closing brace and resolves its details',
  async () => {
    const errors = vi.spyOn(console, 'error');
    onTestFinished(() => errors.mockRestore());
    await openLuaNotebook();
    await placeCursor(await findWord('reader', 'total', 'last'));
    await userEvent.keyboard('{End}{ArrowLeft}{Backspace}{Backspace}{Backspace}{Backspace}');
    await userEvent.keyboard('{Control>} {/Control}');

    const option = await vi.waitFor(
      () => {
        const found = [...document.querySelectorAll('.cm-tooltip-autocomplete [role="option"]')].find(
          candidate => candidate.querySelector('.cm-completionLabel')?.textContent === 'total'
        );
        expect(found).toBeDefined();
        return found!;
      },
      {timeout: CHECKER_TIMEOUT_MS}
    );
    await findTooltip('.cm-completionInfo');
    expect(errors.mock.calls.flat().join(' ')).not.toContain('completion info:');
    await userEvent.click(option);
    await vi.waitFor(() => expect(readSource('reader')).toContain('stats.total}'));
  },
  TEST_TIMEOUT_MS
);

test(
  'Lua completion documentation and signature help retain native function parameters',
  async () => {
    const source = `local stats = {}
---Scale an observed **value**.
---@param value number
---@param factor number
---@return number
function stats.scale(value, factor) return value * factor end
local result = stats.scale(2, 3)`;
    await renderRunnablePage(`---\ntyperion: 1\n---\n\n\`\`\`lua {#geometry}\n${source}\n\`\`\``);
    await vi.waitFor(() => findEditor('geometry'));
    await typeAtEnd('geometry', '\nstats.sc');
    await userEvent.keyboard('{Control>} {/Control}');
    const option = await vi.waitFor(
      () => {
        const found = [...document.querySelectorAll('.cm-tooltip-autocomplete [role="option"]')].find(
          candidate => candidate.querySelector('.cm-completionLabel')?.textContent === 'scale'
        );
        expect(found).toBeDefined();
        return found!;
      },
      {timeout: CHECKER_TIMEOUT_MS}
    );
    const details = await findTooltip('.cm-completionInfo');
    await vi.waitFor(() => expect(details.textContent).toContain('Scale an observed value.'));
    expect(details.querySelector('strong')?.textContent).toBe('value');
    await userEvent.click(option);
    await userEvent.keyboard('(2, ');
    await findTooltip('.cm-typerion-signature');
    await vi.waitFor(() => {
      expect(readSignatureHelp()?.textContent).toContain('Scale an observed value.');
      expect(readActiveParameter()).toBe('factor: number');
    });
  },
  TEST_TIMEOUT_MS
);

test(
  'Lua rename refuses a keyword and updates quoted member uses across cells',
  async () => {
    await openLuaNotebook();
    await placeCursor(await findWord('stats', 'total', 'first'));
    await userEvent.keyboard('{Shift>}{F12}{/Shift}');
    const references = await vi.waitFor(
      () => {
        const found = document.querySelector('.cm-typerion-references');
        expect(found?.textContent).toContain('quoted');
        return found!;
      },
      {timeout: CHECKER_TIMEOUT_MS}
    );
    expect(references.textContent).toContain('reader');
    await userEvent.keyboard('{Escape}');
    await placeCursor(await findWord('stats', 'total', 'first'));
    await userEvent.keyboard('{F2}');
    const field = await vi.waitFor(() => {
      const found = document.querySelector<HTMLInputElement>('.cm-typerion-rename input');
      expect(found).toBe(document.activeElement);
      return found!;
    });
    await userEvent.fill(field, 'end');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => field.getAttribute('aria-invalid'), {timeout: CHECKER_TIMEOUT_MS}).toBe('true');
    expect(readSource('stats')).toContain('total = 3');
    expect(readSource('quoted')).toContain('stats["total"]');

    await userEvent.fill(field, 'amount');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => readSource('stats'), {timeout: CHECKER_TIMEOUT_MS}).toContain('amount = 3');
    expect(readSource('reader')).toContain('stats.amount');
    expect(readSource('quoted')).toContain('stats["amount"]');
  },
  TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

/** @sideEffect Moves the pointer outside editors until their shared hover warmth expires. */
async function coolPointerHover(): Promise<void> {
  await userEvent.hover(document.body, {position: OUTSIDE_CODE_POSITION});
  await expect
    .poll(() => {
      const expiresAt = Number(document.documentElement.getAttribute('data-hover-warm-until') ?? 0);
      return performance.now() >= expiresAt;
    })
    .toBe(true);
}

/** @sideEffect Observes native pointer arrival and the matching hover's DOM. */
function armHoverWatch(expectedText: string): () => number {
  const watch: {startedAt?: number; shownAt?: number} = {};
  const begin = (): void => {
    watch.startedAt ??= performance.now();
  };
  addEventListener('mousemove', begin, {capture: true, once: true});
  const observer = new MutationObserver(() => {
    const tooltip = document.querySelector(HOVER_DOCS);
    if (watch.startedAt === undefined || tooltip?.textContent?.includes(expectedText) !== true) {
      return;
    }
    watch.shownAt = performance.now();
    observer.disconnect();
  });
  observer.observe(document.body, {childList: true, subtree: true, characterData: true});
  onTestFinished(() => {
    removeEventListener('mousemove', begin, {capture: true});
    observer.disconnect();
  });
  return () => {
    if (watch.startedAt === undefined || watch.shownAt === undefined) {
      throw new Error('The requested pointer hover has not appeared yet.');
    }
    return watch.shownAt - watch.startedAt;
  };
}

/** @sideEffect Renders the notebook, and waits for its first check. */
async function openNotebook(): Promise<void> {
  await renderRunnablePage(NOTEBOOK);
  await vi.waitFor(() => expect(document.body.textContent).toContain('No type errors'), {
    timeout: CHECKER_TIMEOUT_MS
  });
  for (const cellName of ['config', 'use', 'more']) {
    await vi.waitFor(() => findEditor(cellName));
  }
}

async function openPythonNotebook(): Promise<void> {
  await renderRunnablePage(PYTHON_NOTEBOOK);
  await vi.waitFor(() => expect(document.body.textContent).toContain('No type errors'), {
    timeout: CHECKER_TIMEOUT_MS
  });
  await vi.waitFor(() => findEditor('geometry'));
}

async function openLuaNotebook(): Promise<void> {
  await renderRunnablePage(LUA_NOTEBOOK);
  await vi.waitFor(() => expect(document.body.textContent).toContain('No type errors'), {
    timeout: CHECKER_TIMEOUT_MS
  });
  for (const cellName of ['stats', 'reader', 'quoted']) {
    await vi.waitFor(() => findEditor(cellName));
  }
}

async function openSqlNotebook(): Promise<void> {
  await renderRunnablePage(SQL_NOTEBOOK);
  await vi.waitFor(() => expect(document.body.textContent).toContain('No type errors'), {
    timeout: CHECKER_TIMEOUT_MS
  });
  for (const cellName of ['planets', 'farthest', 'nearest']) {
    await vi.waitFor(() => findEditor(cellName));
  }
}

function findEditor(cellName: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`.cm-content[aria-label="Source of cell ${cellName}"]`);
  if (found === null) {
    throw new Error(`Cell ${cellName}’s editor hasn’t loaded.`);
  }
  return found;
}

function readSource(cellName: string): string {
  return [...findEditor(cellName).querySelectorAll('.cm-line')].map(line => line.textContent).join('\n');
}

/**
 * Where `word` sits in a cell's editor, at its first or last appearance: its line, and its middle within
 * that line, for a press or a hover there.
 */
async function findWord(
  cellName: string,
  word: string,
  which: 'first' | 'last'
): Promise<{readonly line: HTMLElement; readonly position: {readonly x: number; readonly y: number}}> {
  return vi.waitFor(() => {
    const places = [...findEditor(cellName).querySelectorAll<HTMLElement>('.cm-line')].flatMap(line => {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      const found: {line: HTMLElement; node: Text; index: number}[] = [];
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const index = (node.textContent ?? '').indexOf(word);
        if (index !== -1 && node instanceof Text) {
          found.push({line, node, index});
        }
      }
      return found;
    });
    const place = which === 'first' ? places[0] : places.at(-1);
    if (place === undefined) {
      throw new Error(`No ${word} in cell ${cellName}.`);
    }
    const range = document.createRange();
    range.setStart(place.node, place.index);
    range.setEnd(place.node, place.index + word.length);
    const box = range.getBoundingClientRect();
    const lineBox = place.line.getBoundingClientRect();
    return {
      line: place.line,
      position: {x: box.left + box.width / 2 - lineBox.left, y: box.top + box.height / 2 - lineBox.top}
    };
  });
}

async function findTooltip(selector: string): Promise<HTMLElement> {
  return vi.waitFor(
    () => {
      const found = document.querySelector<HTMLElement>(selector);
      if (found === null) {
        throw new Error(`No ${selector} yet.`);
      }
      return found;
    },
    {timeout: CHECKER_TIMEOUT_MS}
  );
}

/** The signature help showing now. The editor draws a new one each time the help changes. */
function readSignatureHelp(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.cm-typerion-signature');
}

function readActiveParameter(): string | null | undefined {
  return readSignatureHelp()?.querySelector('.cm-typerion-active-parameter')?.textContent;
}

/** @sideEffect Clicks in the middle of a word, which puts the cursor inside it. */
async function placeCursor(word: Awaited<ReturnType<typeof findWord>>): Promise<void> {
  await userEvent.click(word.line, {position: word.position});
}

/** @sideEffect Types `text` at the end of a cell's editor. */
async function typeAtEnd(cellName: string, text: string): Promise<void> {
  await userEvent.click(findEditor(cellName));
  // Down a page reaches a short cell's last line, whose end is the cell's.
  await userEvent.keyboard('{PageDown}{End}');
  await userEvent.keyboard(text);
}
