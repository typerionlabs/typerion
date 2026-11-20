import {describe, expect, it} from 'vitest';

import {computeDiagramGate} from '#/diagramChecks.ts';

/*
 * Constants.
 */

const DIAGRAM = '```dot\ndigraph { a -> b }\n```\n';

const EDITED = '```dot\ndigraph { a -> }\n```\n';

const ERROR = {
  from: 0,
  to: 1,
  line: 1,
  column: 1,
  severity: 'error',
  message: 'Graphviz can’t read line 1 of this diagram.',
  code: undefined,
  isTypeError: false
} as const;

/*
 * Tests.
 */

describe('computeDiagramGate', () => {
  it('waits for an answer about the text as it stands, never one about older text', () => {
    const answers = new Map([['notes', {source: DIAGRAM, problems: []}]]);
    expect(computeDiagramGate([{cellName: 'notes', source: EDITED}], answers)).toEqual({kind: 'checking'});
    expect(computeDiagramGate([{cellName: 'notes', source: DIAGRAM}], answers)).toEqual({
      kind: 'checked',
      errorCount: 0
    });
  });

  it('counts each diagram error, and has nothing to wait for in a cell with no diagram', () => {
    const answers = new Map([['notes', {source: EDITED, problems: [ERROR]}]]);
    const sources = [
      {cellName: 'notes', source: EDITED},
      {cellName: 'intro', source: 'Plain prose.'}
    ];
    expect(computeDiagramGate(sources, answers)).toEqual({kind: 'checked', errorCount: 1});
  });

  it('says when the checker couldn’t load, so a host doesn’t wait for it forever', () => {
    const answers = new Map([['notes', {source: DIAGRAM, failure: 'The diagram checker couldn’t load.'}]]);
    expect(computeDiagramGate([{cellName: 'notes', source: DIAGRAM}], answers)).toEqual({
      kind: 'crashed',
      message: 'The diagram checker couldn’t load.'
    });
  });
});
