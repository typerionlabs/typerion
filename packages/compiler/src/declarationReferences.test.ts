import {describe, expect, it} from 'vite-plus/test';

import {
  listDeclarationReferences,
  listReferenceSites,
  rewriteDeclarationReferences
} from '#/declarationReferences.ts';

/*
 * Constants.
 */

const DECLARATION = `/// <reference path="./global.d.ts" />
/// <reference types="node" />
import * as CSS from "https://esm.sh/csstype@3.2.3/index.d.ts";
import React = require("https://esm.sh/@types/react@19.3.0/index.d.ts");
export { Chart } from './Chart.d.ts';
type Lazy = typeof import('./lazy.d.ts');`;

/** What esm.sh serves for a JSDoc example, with its package path rewritten to look like a file. */
const EXAMPLE = `/**
 * @example
 * import x from 'not-a-real-package';
 * import { maxTime } from "./constants/date-fns/constants";
 * const later = await import('./later.d.ts');
 */
// export * from './line-comment.d.ts';
export declare const note: "import './in-a-string.d.ts'";
export declare const from: 'from "./after-from.d.ts"';
export * from './real.d.ts';
import './side-effect.d.ts';`;

/*
 * Tests.
 */

describe('listReferenceSites', () => {
  it('lists every kind of reference once', () => {
    expect(listDeclarationReferences(listReferenceSites(DECLARATION))).toEqual([
      './global.d.ts',
      'node',
      'https://esm.sh/csstype@3.2.3/index.d.ts',
      'https://esm.sh/@types/react@19.3.0/index.d.ts',
      './Chart.d.ts',
      './lazy.d.ts'
    ]);
  });

  it('skips specifiers in comments and other strings, and keeps the real imports beside them', () => {
    expect(listDeclarationReferences(listReferenceSites(EXAMPLE))).toEqual([
      './real.d.ts',
      './side-effect.d.ts'
    ]);
  });
});

describe('rewriteDeclarationReferences', () => {
  it('points fetched references at in-memory paths and leaves the rest alone', () => {
    const rewritten = rewriteDeclarationReferences(
      DECLARATION,
      listReferenceSites(DECLARATION),
      new Map([
        ['https://esm.sh/csstype@3.2.3/index.d.ts', '/esm.sh/csstype@3.2.3/index.d.ts'],
        ['./Chart.d.ts', '/esm.sh/@tanstack/react-charts@1.1.0/dist/Chart.d.ts'],
        ['node', '/esm.sh/@types/node@22.0.0/index.d.ts']
      ])
    );

    expect(rewritten).toBe(`/// <reference path="./global.d.ts" />
/// <reference path="/esm.sh/@types/node@22.0.0/index.d.ts" />
import * as CSS from "/esm.sh/csstype@3.2.3/index.d.ts";
import React = require("https://esm.sh/@types/react@19.3.0/index.d.ts");
export { Chart } from '/esm.sh/@tanstack/react-charts@1.1.0/dist/Chart.d.ts';
type Lazy = typeof import('./lazy.d.ts');`);
  });

  it('leaves a specifier in a comment as written', () => {
    const rewritten = rewriteDeclarationReferences(
      EXAMPLE,
      listReferenceSites(EXAMPLE),
      new Map([['./constants/date-fns/constants', '/esm.sh/x.d.ts']])
    );

    expect(rewritten).toBe(EXAMPLE);
  });

  it('writes a reference whose path holds `$&` as it is, not as a replacement pattern', () => {
    const text = "export * from './a$&.d.ts';";
    const rewritten = rewriteDeclarationReferences(
      text,
      listReferenceSites(text),
      new Map([['./a$&.d.ts', '/esm.sh/lib@1.0.0/a$&.d.ts']])
    );

    expect(rewritten).toBe("export * from '/esm.sh/lib@1.0.0/a$&.d.ts';");
  });
});
