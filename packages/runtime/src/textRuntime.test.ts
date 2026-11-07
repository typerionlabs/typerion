import {afterEach, describe, expect, test} from 'vite-plus/test';

import {disposers, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import {EXPORT_PREVIEW_MS, MAX_CELL_TEXT_LENGTH, MAX_CELL_TEXT_VALUES} from '#/schemas/messages.ts';
import type {RunCell, RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Constants.
 */

/** Independent sandbox work finishes after any export-preview timer scheduled by the failed origin. */
const EXPORT_PREVIEW_BARRIER_MS = EXPORT_PREVIEW_MS * 2;

const PRODUCER: RunCell = {
  name: 'values',
  javascript: `
import {slider, button} from 'typerion:input';
import {computed, effect} from 'typerion:signal';
export const amount = slider({value: 1, min: 1, max: 3, step: 1});
export const recall = button({label: 'Recall'});
export const value = computed(() => amount.get() === 3 ? 'x'.repeat(${MAX_CELL_TEXT_LENGTH + 1}) : String(amount.get()));
const retained = globalThis.retainedTextDisplays ??= new Set();
export function save(display) { retained.add(display); }
effect(() => {
  if (recall.get() === 0) { return; }
  for (const display of retained) {
    try { display(recall.get() === 3 ? 'x'.repeat(${MAX_CELL_TEXT_LENGTH + 1}) : 'retained'); }
    catch (error) { console.log(error.message); }
  }
});`
};

const PROSE: RunCell = {
  name: 'prose',
  javascript: `
import {display} from 'typerion:text';
import {value, save} from 'cell:values';
console.log('body');
display(value, null, undefined, true, false, '<literal>');
save(display);`
};

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers) {
    dispose();
  }
  disposers.length = 0;
});

describe('typerion:text in the runtime', () => {
  test('sends ordered live text through the checked host channel without rerunning its body', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [PRODUCER, PROSE]);
    expect(readText(runtime.messages)).toEqual([['1', '', '', 'true', 'false', '<literal>']]);
    const since = runtime.messages.length;

    runtime.host.setControl('values', 0, 2);
    await waitForText(runtime, ['2', '', '', 'true', 'false', '<literal>'], since);

    expect(runtime.messages.slice(since).filter(message => message.type === 'cell-started')).toEqual([]);
    expect(
      runtime.messages
        .filter(message => message.type === 'cell-log' && message.name === 'prose')
        .flatMap(message => (message.type === 'cell-log' ? message.entries.map(entry => entry.text) : []))
    ).toEqual(['body']);
    expect(runtime.messages.filter(message => message.type === 'uncaught')).toEqual([]);
  });

  test('retires deleted and renamed subscriptions and retained calls before a name is reused', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [PRODUCER, PROSE]);
    runtime.host.dropCells(['prose']);
    const sinceDrop = runtime.messages.length;
    runtime.host.setControl('values', 1, 1);
    await runtime.waitFor(
      message =>
        runtime.messages.indexOf(message) >= sinceDrop &&
        message.type === 'cell-log' &&
        message.entries.some(entry => entry.text.includes('run ended'))
    );
    runtime.host.setControl('values', 0, 2);
    // Host control moves do not echo. The producer's export preview acknowledges its settled value.
    await runtime.waitFor(
      message =>
        runtime.messages.indexOf(message) >= sinceDrop &&
        message.type === 'exports-changed' &&
        message.name === 'values' &&
        message.exports.some(entry => entry.name === 'amount' && entry.preview === 'signal 2')
    );
    expect(readText(runtime.messages.slice(sinceDrop))).toEqual([]);

    await runAndWait(runtime, [PRODUCER, {...PROSE, name: 'renamed'}]);
    const sinceReuse = runtime.messages.length;
    await runAndWait(runtime, [
      PRODUCER,
      {
        name: 'prose',
        javascript: `import {display} from 'typerion:text';
import {value, save} from 'cell:values'; display('current', value); save(display);`
      }
    ]);
    expect(readText(runtime.messages.slice(sinceReuse))).toEqual([['current', '2']]);
    const sinceChange = runtime.messages.length;
    runtime.host.setControl('values', 0, 1);
    await waitForText(runtime, ['current', '1'], sinceChange);
    expect(runtime.messages.slice(sinceChange).filter(message => message.type === 'cell-text')).toMatchObject(
      [{name: 'prose', values: ['current', '1']}]
    );
    runtime.host.setControl('values', 1, 2);
    await waitForText(runtime, ['retained'], sinceChange);
    expect(runtime.messages.slice(sinceChange).filter(message => message.type === 'cell-text')).toMatchObject(
      [{name: 'prose'}, {name: 'prose'}]
    );
  });

  test.each([
    `display(...Array.from({length: ${MAX_CELL_TEXT_VALUES + 1}}, () => ''));`,
    `display('x'.repeat(${MAX_CELL_TEXT_LENGTH}), 'y');`
  ])('fails authored over-budget output visibly instead of silently dropping it', async javascript => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'prose', javascript: `import {display} from 'typerion:text'; ${javascript}`}
    ]);

    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'prose', error: expect.stringContaining('Text display accepts')}
    ]);
    expect(
      runtime.messages.filter(
        message =>
          message.type === 'cell-finished' || message.type === 'cell-text' || message.type === 'uncaught'
      )
    ).toEqual([]);
  });

  test('does not publish a successful module when its body catches a text-budget failure', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'prose',
        javascript: `import {display} from 'typerion:text';
try { display('x'.repeat(${MAX_CELL_TEXT_LENGTH + 1})); } catch {}
export const finished = true;`
      }
    ]);

    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'prose', error: expect.stringContaining('Text display accepts')}
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-finished' || message.type === 'uncaught')
    ).toEqual([]);
  });

  test('does not publish exports or run dependent readers after a lazy export catches a text-budget failure', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'origin',
        javascript: `import {display} from 'typerion:text';
import {computed} from 'typerion:signal';
export const value = computed(() => {
  try { display('x'.repeat(${MAX_CELL_TEXT_LENGTH + 1})); } catch {}
  return 1;
});`
      },
      {
        name: 'reader',
        javascript: `import {value} from 'cell:origin';
console.log('reader ran');
export const seen = value.get();`
      }
    ]);

    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'origin', error: expect.stringContaining('Text display accepts')}
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-finished')).toEqual([]);
    expect(runtime.messages.filter(message => message.type === 'cell-skipped')).toMatchObject([
      {name: 'reader', blockedBy: 'origin'}
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-started' && message.name === 'reader')
    ).toEqual([]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-log' && message.name === 'reader')
    ).toEqual([]);
    expect(runtime.messages.filter(message => message.type === 'uncaught')).toEqual([]);
  });

  test('does not emit delayed export previews when an authored getter fails watch initialization', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'origin',
        javascript: `import {display} from 'typerion:text';
import {computed} from 'typerion:signal';
const reads = {count: 0};
const object = {
  get x() {
    reads.count += 1;
    if (reads.count === 2) {
      try { display('x'.repeat(${MAX_CELL_TEXT_LENGTH + 1})); } catch {}
    }
    return reads.count;
  }
};
export const value = computed(() => object);`
      },
      {
        name: 'barrier',
        javascript: `await new Promise(resolve => setTimeout(resolve, ${EXPORT_PREVIEW_BARRIER_MS}));
export const ready = true;`
      }
    ]);

    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'origin', error: expect.stringContaining('Text display accepts')}
    ]);
    expect(runtime.messages.filter(message => message.type === 'cell-finished')).toMatchObject([
      {name: 'barrier', exports: [{name: 'ready', preview: 'true'}]}
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'exports-changed' && message.name === 'origin')
    ).toEqual([]);
    expect(runtime.messages.filter(message => message.type === 'uncaught')).toEqual([]);
  });

  test('turns oversized live updates into cell failures and rejects its retained display afterwards', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [PRODUCER, PROSE]);
    const since = runtime.messages.length;
    runtime.host.setControl('values', 0, 3);
    await runtime.waitFor(
      message => runtime.messages.indexOf(message) >= since && message.type === 'cell-failed'
    );
    expect(runtime.messages.slice(since).filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'prose', error: expect.stringContaining(`${MAX_CELL_TEXT_LENGTH} UTF-16`)}
    ]);
    runtime.host.setControl('values', 0, 2);
    runtime.host.setControl('values', 1, 1);
    await runtime.waitFor(
      message =>
        runtime.messages.indexOf(message) >= since &&
        message.type === 'cell-log' &&
        message.entries.some(entry => entry.text.includes('run ended'))
    );
    expect(readText(runtime.messages.slice(since))).toEqual([]);
    expect(runtime.messages.slice(since).filter(message => message.type === 'uncaught')).toEqual([]);
  });

  test('fails a pending async body when its displayed signal exceeds the budget', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'prose',
        javascript: `import {display} from 'typerion:text';
import {signal} from 'typerion:signal';
const value = signal('small'); display(value);
setTimeout(() => value.set('x'.repeat(${MAX_CELL_TEXT_LENGTH + 1})), 0);
await new Promise(() => {});`
      }
    ]);

    expect(readText(runtime.messages)).toEqual([['small']]);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'prose', error: expect.stringContaining('Text display accepts')}
    ]);
    expect(
      runtime.messages.filter(message => message.type === 'cell-finished' || message.type === 'uncaught')
    ).toEqual([]);
  });

  test('fails an active retained display call even when its caller catches the error', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [PRODUCER, PROSE]);
    const since = runtime.messages.length;
    runtime.host.setControl('values', 1, 3);
    await runtime.waitFor(
      message => runtime.messages.indexOf(message) >= since && message.type === 'cell-failed'
    );

    expect(runtime.messages.slice(since).filter(message => message.type === 'cell-failed')).toMatchObject([
      {name: 'prose', error: expect.stringContaining('Text display accepts')}
    ]);
    expect(readText(runtime.messages.slice(since))).toEqual([]);
    expect(runtime.messages.slice(since).filter(message => message.type === 'uncaught')).toEqual([]);
  });

  test('removes display effects and rejects retained calls when the body fails', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      PRODUCER,
      {...PROSE, javascript: `${PROSE.javascript}\nthrow new Error('Body failed');`}
    ]);
    const since = runtime.messages.length;
    runtime.host.setControl('values', 0, 2);
    runtime.host.setControl('values', 1, 1);
    await runtime.waitFor(
      message =>
        runtime.messages.indexOf(message) >= since &&
        message.type === 'cell-log' &&
        message.entries.some(entry => entry.text.includes('run ended'))
    );

    expect(readText(runtime.messages.slice(since))).toEqual([]);
  });
});

/*
 * Helpers.
 */

function readText(messages: readonly RuntimeMessage[]): readonly (readonly string[])[] {
  return messages.flatMap(message => (message.type === 'cell-text' ? [message.values] : []));
}

async function waitForText(runtime: Runtime, values: readonly string[], since: number): Promise<void> {
  await runtime.waitFor(
    message =>
      runtime.messages.indexOf(message) >= since &&
      message.type === 'cell-text' &&
      JSON.stringify(message.values) === JSON.stringify(values)
  );
}
