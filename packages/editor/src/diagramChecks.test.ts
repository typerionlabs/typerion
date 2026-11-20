import {describe, expect, it, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {computeDiagramGate, createDiagramAsker} from '#/diagramChecks.ts';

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

describe('createDiagramAsker', () => {
  it('drops a slow answer about older text, so the newer one stands and the gate settles', async () => {
    const slow = createDeferred<readonly CellProblem[]>();
    const check = vi
      .fn<(source: string) => Promise<readonly CellProblem[]>>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce([ERROR]);
    const answers = new Map<string, Parameters<Parameters<typeof createDiagramAsker>[1]>[1]>();
    const asker = createDiagramAsker(check, (cellName, answer) => answers.set(cellName, answer));

    asker.ask('notes', DIAGRAM);
    asker.ask('notes', EDITED);
    await vi.waitFor(() => expect(answers.get('notes')).toEqual({source: EDITED, problems: [ERROR]}));
    slow.resolve([]);
    await slow.promise;
    await Promise.resolve();

    expect(answers.get('notes')).toEqual({source: EDITED, problems: [ERROR]});
    expect(computeDiagramGate([{cellName: 'notes', source: EDITED}], answers)).toEqual({
      kind: 'checked',
      errorCount: 1
    });
  });

  it('asks again when a check couldn’t run, and answers with its second try', async () => {
    const check = vi
      .fn<(source: string) => Promise<readonly CellProblem[]>>()
      .mockRejectedValueOnce(new Error('worker stopped'))
      .mockResolvedValueOnce([ERROR]);
    const answers = new Map<string, Parameters<Parameters<typeof createDiagramAsker>[1]>[1]>();
    const asker = createDiagramAsker(check, (cellName, answer) => answers.set(cellName, answer));

    asker.ask('notes', DIAGRAM);

    await vi.waitFor(() => expect(answers.get('notes')).toEqual({source: DIAGRAM, problems: [ERROR]}));
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('answers a check that couldn’t run twice with a failure, and asks again when the text comes back', async () => {
    const check = vi
      .fn<(source: string) => Promise<readonly CellProblem[]>>()
      .mockRejectedValueOnce(new Error('worker stopped'))
      .mockRejectedValueOnce(new Error('worker stopped'))
      .mockResolvedValueOnce([]);
    const answers = new Map<string, Parameters<Parameters<typeof createDiagramAsker>[1]>[1]>();
    const asker = createDiagramAsker(check, (cellName, answer) => answers.set(cellName, answer));

    asker.ask('notes', DIAGRAM);
    await vi.waitFor(() =>
      expect(answers.get('notes')).toEqual({
        source: DIAGRAM,
        failure: 'The diagram check couldn’t run. Edit the notebook or reload the page to try again.'
      })
    );
    asker.ask('notes', DIAGRAM);
    await vi.waitFor(() => expect(answers.get('notes')).toEqual({source: DIAGRAM, problems: []}));
    expect(check).toHaveBeenCalledTimes(3);
  });
});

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

  it('says when the check couldn’t run, so a host doesn’t wait for it forever', () => {
    const failure = 'The diagram check couldn’t run. Edit the notebook or reload the page to try again.';
    const answers = new Map([['notes', {source: DIAGRAM, failure}]]);
    expect(computeDiagramGate([{cellName: 'notes', source: DIAGRAM}], answers)).toEqual({
      kind: 'crashed',
      message: failure
    });
  });
});
