import {describe, expect, it} from 'vite-plus/test';

import {computeCellSignatureHelp} from '#/signatureHelp.ts';

/*
 * Constants.
 */

const LABEL = 'scale(value: number, factor: number): number';

/*
 * Tests.
 */

describe('computeCellSignatureHelp', () => {
  it("marks each parameter as a span of the label, from its text or from offsets, with the help's active one", () => {
    const help = computeCellSignatureHelp({
      signatures: [
        {
          label: LABEL,
          documentation: 'Multiplies.',
          parameters: [
            {label: 'value: number'},
            {label: [21, 35], documentation: {kind: 'markdown', value: 'How much.'}}
          ]
        }
      ],
      activeParameter: 1
    });

    const [signature] = help.signatures;
    expect(signature?.parameters.map(({from, to}) => LABEL.slice(from, to))).toEqual([
      'value: number',
      'factor: number'
    ]);
    expect(signature?.activeParameter).toBe(1);
    expect(signature?.documentation).toBe('Multiplies.\n\nHow much.');
  });

  it("gives the help's active parameter only to its active signature, after a signature's own", () => {
    const help = computeCellSignatureHelp({
      signatures: [{label: 'f(a, b)'}, {label: 'g(a)', activeParameter: 0}, {label: 'h()'}],
      activeSignature: 0,
      activeParameter: 1
    });

    expect(help.signatures.map(signature => signature.activeParameter)).toEqual([1, 0, undefined]);
  });
});
