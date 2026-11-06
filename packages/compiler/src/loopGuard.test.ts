import {runInThisContext} from 'node:vm';

import {afterEach, describe, expect, it, vi} from 'vite-plus/test';

import {readEmittedModule} from '#/emittedJavaScript.ts';

/*
 * Constants.
 */

const CHECK_KEY = Symbol.for('typerion.loopCheck');

const PRELUDE =
  "let __typerionLoopTicks = 0; const __typerionLoopCheck = globalThis[Symbol.for('typerion.loopCheck')] ?? (() => {}); ";

const CHECK = 'if (++__typerionLoopTicks === 4096) { __typerionLoopTicks = 0; __typerionLoopCheck(); } ';

/*
 * Tests.
 */

describe('guardLoops', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, CHECK_KEY);
  });

  it('puts the check first in each kind of braced loop body', () => {
    const input = [
      'while (a) { x(); }',
      'do { x(); } while (a);',
      'for (let i = 0; i < 3; i++) { x(); }',
      'for (const k in o) { x(); }',
      'for (const v of xs) { x(); }',
      'for await (const v of xs) { x(); }'
    ].join('\n');
    expect(guard(input)).toBe(
      PRELUDE +
        [
          `while (a) {${CHECK} x(); }`,
          `do {${CHECK} x(); } while (a);`,
          `for (let i = 0; i < 3; i++) {${CHECK} x(); }`,
          `for (const k in o) {${CHECK} x(); }`,
          `for (const v of xs) {${CHECK} x(); }`,
          `for await (const v of xs) {${CHECK} x(); }`
        ].join('\n')
    );
  });

  it('wraps an unbraced body, an empty one and nested unbraced loops in a block', () => {
    const input =
      'while (a) y();\nfor (;;);\ndo x(); while (a)\nfor (const v of xs) if (v) c();\nwhile (a) while (b) y()';
    expect(guard(input)).toBe(
      PRELUDE +
        [
          `while (a) { ${CHECK}y(); }`,
          `for (;;){ ${CHECK}; }`,
          `do { ${CHECK}x(); } while (a)`,
          `for (const v of xs) { ${CHECK}if (v) c(); }`,
          `while (a) { ${CHECK}while (b) { ${CHECK}y() } }`
        ].join('\n')
    );
  });

  it('guards loops in every kind of function and class body', () => {
    const input = [
      'function* g() { for (;;) { yield 1; } }',
      'async function f() { while (a) { await b; } }',
      'class C { m() { while (a) {} } get p() { while (a) {} } static { while (a) {} } }',
      'const h = () => { while (a) {} };'
    ].join('\n');
    const output = guard(input);
    expect(output.split(CHECK).length - 1).toBe(6);
    expect(output.split('\n').length).toBe(input.split('\n').length);
  });

  it('leaves loop-shaped text in strings, templates, regexes and comments byte-identical', () => {
    const input = [
      "const s = 'while (true) {}';",
      'const t = `for (;;) {} ${"do {} while (1)"}`;',
      'const r = /while (true) {}/;',
      '// for (;;) {}',
      '/* while (true) {} */ while (a) {}'
    ].join('\n');
    expect(guard(input)).toBe(PRELUDE + input.replace('*/ while (a) {}', `*/ while (a) {${CHECK}}`));
  });

  it('keeps a hashbang first', () => {
    expect(guard('#!/usr/bin/env node\nwhile (a) {}')).toBe(
      `#!/usr/bin/env node\n${PRELUDE}while (a) {${CHECK}}`
    );
  });

  it('calls the check once per 4096 iterations', () => {
    const check = vi.fn();
    Reflect.set(globalThis, CHECK_KEY, check);
    run('for (let i = 0; i < 10000; i++) {}');
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('keeps what loops compute: sums, labels, continue and generators', () => {
    const source = [
      'let sum = 0; for (let i = 0; i < 100; i++) sum += i; out.sum = sum;',
      'const pairs = [];',
      'outer: for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) {',
      '  if (j === i) continue outer; if (i === 3) break outer; if (j === 2) continue; pairs.push([i, j]); } }',
      'out.pairs = pairs;',
      'let n = 0; do n++; while (n < 5); out.n = n;',
      'function* count(limit) { let i = 0; while (i < limit) { yield i++; } }',
      'out.yielded = [...count(4)];'
    ].join('\n');
    expect(run(source)).toEqual({
      sum: 4950,
      pairs: [
        [1, 0],
        [2, 0],
        [2, 1]
      ],
      n: 5,
      yielded: [0, 1, 2, 3]
    });
  });
});

/*
 * Helpers.
 */

function guard(source: string): string {
  const module = readEmittedModule(source);
  if (module === undefined) {
    throw new Error('Expected the source to parse.');
  }
  return module.javascript;
}

/** Runs the guarded `source` as a function body with an `out` object to write results into. */
function run(source: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // Running the rewritten text is the point: it proves the guarded code still runs the same.
  const body = runInThisContext(`(out) => {\n${guard(source)}\n}`) as (target: typeof out) => void;
  body(out);
  return out;
}
