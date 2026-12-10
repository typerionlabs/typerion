import assert from 'node:assert/strict';
import {createContext, SourceTextModule, SyntheticModule} from 'node:vm';

import {buildNotebook} from '@typerionlabs/compiler';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {readNotebookFile} from '@typerionlabs/format';
import type {Cell} from '@typerionlabs/format';
import type {RunCell, RuntimeHost, RuntimeMessage} from '@typerionlabs/runtime';
import {
  computeCellModuleSource,
  createControls,
  createControlSession,
  createRunScheduler,
  listCellImports,
  planExecution
} from '@typerionlabs/runtime/execution';
import fc from 'fast-check';

import {deriveDraftReadiness} from '#/draftReadiness.ts';
import type {DraftObservation} from '#/draftReadiness.ts';
import {readRunSources, runReaderProgram} from '#/readerProgram.ts';
import {prepareResultInputs, trackResultSources} from '#/resultFreshness.ts';
import {planRun} from '#/runPlan.ts';
import type {RunTargets} from '#/runPlan.ts';
import {applyRuntimeMessage, NO_RUN, readPlannedSignatures} from '#/runStates.ts';

/*
 * Types.
 */

type Step = RunCell & {readonly javascript: string; readonly cellImports: readonly string[] | undefined};
type Batch = {readonly id: number; readonly snapshot: readonly Cell[]};
export type Command = {
  readonly op: 'add' | 'edit' | 'move' | 'delete' | 'control' | 'run' | 'runAll' | 'settle';
  readonly target: number;
  readonly source: number;
};
export type Observations = {readonly text: number; readonly convergence: number};

/*
 * Constants.
 */

export const ORDERING_SEED = 40402026;
const MAX_CELLS = 9;
const DRAIN_TURNS = 2000;
const SOURCES = [
  'export const value: number = 1;',
  'export const value: number = 2;',
  'export const value: number = 1 + 0;',
  'import {value as input} from "cell:a"; export const value = input + 1;',
  'import {value as input} from "cell:b"; export const value = input * 2;',
  'import {slider} from "typerion:input"; export const choice = slider({min: 0, max: 9, value: 1, label: "Amount"}); export const value = choice.get();',
  'throw new Error("Deliberate failure"); export const value = 0;',
  'import {value as input} from "cell:a"; const snapshot = input; await new Promise<void>(resolve => setTimeout(resolve, 1)); export const value = snapshot + 10;',
  'import {choice} from "cell:control"; const snapshot = choice.get(); await new Promise<void>(resolve => setTimeout(resolve, 1)); export const value = snapshot + 20;'
];
const INITIAL = readNotebookFile(
  `---\ntyperion: 1\n---\n\n${['a', 'b', 'control', 'slow', 'failure'].map((name, index) => `\`\`\`ts {#${name}}\n${SOURCES[[0, 3, 5, 7, 6][index]!]!}\n\`\`\`\n`).join('\n')}\nText.\n`
).notebook!;
const GREEN = {
  kind: 'checked',
  errorCount: 0,
  isEveryErrorATypeError: true,
  notebookProblem: undefined
} as const;
const NO_DIAGRAMS = {kind: 'checked', errorCount: 0} as const;
const tools = await loadCompileTools({
  fetch: async () => {
    throw new Error('Unexpected network');
  }
});

export const orderingSequences = fc.array(
  fc.record({
    op: fc.constantFrom<Command['op']>('add', 'edit', 'move', 'delete', 'control', 'run', 'runAll', 'settle'),
    target: fc.integer({min: 0, max: 15}),
    source: fc.integer({min: 0, max: SOURCES.length - 1})
  }),
  {minLength: 1, maxLength: 24}
);

/*
 * Helpers.
 */

/** @sideEffect Compiles and executes a bounded command sequence in an isolated Node realm. */
export async function exerciseOrderings(commands: readonly Command[]): Promise<Observations> {
  const driver = new OrderingDriver();
  try {
    await driver.run();
    await driver.settle();
    for (const command of commands) {
      await driver.apply(command);
    }
    await driver.settle();
    driver.checkIdle();
    driver.checkFreshness();
    const plan = await driver.run();
    await driver.settle();
    driver.checkIdle();
    const canCompare = plan.kind === 'run' && plan.satOut.length === 0;
    if (canCompare) {
      driver.checkFinal();
    }
    return {text: driver.textChecks, convergence: Number(canCompare)};
  } finally {
    await driver.settle();
  }
}

class OrderingDriver {
  notebook = structuredClone(INITIAL);
  // The app tracks sources before checking, including the first check before any run.
  state = trackResultSources(NO_RUN, this.notebook.cells);
  revision = 0;
  nextName = 1;
  runId = 0;
  admission: DraftObservation['admission'];
  modules = new Map<string, SourceTextModule>();
  sessions = new Map<string, ReturnType<typeof createControlSession>>();
  choices = new Map<string, number>();
  gates: (() => void)[] = [];
  batches = new Set<Promise<void>>();
  busy: 'busy' | 'idle' = 'idle';
  shownSources = new Map<string, readonly Cell[]>();
  textChecks = 0;
  // Node modules stand in for iframe module URLs. Gates release cell timers without wall-clock sleeps.
  context = createContext({
    setTimeout: (callback: () => void) => {
      this.gates = this.gates.concat(callback);
    }
  });
  scheduler = createRunScheduler<Step, Batch, 'typescript'>({
    readLane: () => 'typescript',
    checkHasConflict: () => false,
    onActivityChange: activity => {
      this.busy = activity;
    },
    runStep: (batch, step) => this.execute(batch, step),
    skipStep: (batch, step, blockedBy) =>
      this.receive({
        channel: 'typerion-runtime',
        type: 'cell-skipped',
        name: step.name,
        runId: batch.id,
        blockedBy,
        waitingForFile: undefined
      })
  });

  receive(message: RuntimeMessage): void {
    this.state = applyRuntimeMessage(this.state, message);
  }

  async plan(targets: RunTargets = 'every cell') {
    const result = await buildNotebook(tools, this.notebook, async () => ({kind: 'missing'}));
    return await planRun({kind: 'checked', result}, this.notebook, 'left out', targets);
  }

  async readiness() {
    const plan = await this.plan();
    const hasRun = plan.kind === 'run';
    return deriveDraftReadiness(
      {
        revision: this.revision,
        preparing: false,
        frameKey: 0,
        admission: this.admission,
        settled: {
          revision: this.revision,
          check: GREEN,
          names: hasRun ? plan.executed : [],
          emptyCells: new Set(),
          signatureByCell: hasRun ? plan.signatureByCell : undefined,
          blockedReason: hasRun ? undefined : plan.reason
        }
      },
      this.state,
      0,
      NO_DIAGRAMS
    ).run;
  }

  async run(target?: string) {
    const targets =
      target === undefined
        ? 'every cell'
        : {cells: [target], lastRunSignatureByCell: readPlannedSignatures(this.state)};
    const plan = await this.plan(targets);
    if (plan.kind !== 'run') {
      return plan;
    }
    const previous = this.state.cells;
    // Only the iframe transport is replaced. Real admission captures sources, signatures and inputs.
    const session = {
      runtimeRef: {
        current: {run: (cells, _packages, options) => this.enqueue(cells, options)} as Pick<
          RuntimeHost,
          'run'
        >
      },
      runs: {
        update: (change: (run: typeof this.state) => typeof this.state) => {
          this.state = change(this.state);
        }
      }
    } as Parameters<typeof runReaderProgram>[0];
    const id = runReaderProgram(
      session,
      plan.cells,
      plan.moduleUrlByPackage,
      await readRunSources(this.notebook.cells),
      'all',
      undefined,
      'ordering fixture',
      undefined,
      plan.satOut,
      {
        cells: plan.executed,
        signatureByCell: plan.signatureByCell,
        resultInputs: await prepareResultInputs(plan.cells, this.notebook.cells)
      }
    );
    assert.notEqual(id, undefined);
    this.admission = {
      revision: this.revision,
      frameKey: 0,
      signatureByCell: plan.signatureByCell,
      runId: id!,
      scope: 'all',
      previous
    };
    return plan;
  }

  enqueue(cells: readonly RunCell[], options: Parameters<RuntimeHost['run']>[2]): number {
    const id = ++this.runId;
    const snapshot = this.notebook.cells;
    const steps = cells.map(cell => {
      const javascript = 'javascript' in cell ? cell.javascript : '';
      return {...cell, javascript, cellImports: listCellImports(javascript)};
    });
    const selected = planExecution(steps, {
      execute: options?.execute ?? steps.map(step => step.name),
      heldCells: options?.heldCells ?? [],
      rootNames: new Set(steps.map(step => step.name)),
      readHasFinished: name => this.modules.has(name)
    });
    // Messages arrive after synchronous host admission, as they do across the iframe's message port.
    const promise = Promise.resolve().then(async () => {
      await this.scheduler.add(
        {id, snapshot},
        steps.filter(step => selected.has(step.name))
      );
      this.receive({channel: 'typerion-runtime', type: 'run-finished', runId: id});
    });
    this.batches.add(promise);
    void promise.then(
      () => this.batches.delete(promise),
      () => this.batches.delete(promise)
    );
    return id;
  }

  async execute(batch: Batch, step: Step): Promise<'finished' | 'failed'> {
    this.receive({channel: 'typerion-runtime', type: 'cell-started', name: step.name, runId: batch.id});
    const session = createControlSession(step.name, this.sessions.get(step.name)?.keep() ?? []);
    this.sessions.set(step.name, session);
    const input = createControls(session.placer);
    const inputModule = new SyntheticModule(
      ['slider'],
      function () {
        this.setExport('slider', input.slider);
      },
      {context: this.context}
    );
    const prelude = new SyntheticModule([], function () {}, {context: this.context});
    const resolved = new Map<string, SourceTextModule | SyntheticModule>(
      [...this.modules].map(([name, module]) => [`cell:${name}`, module])
    );
    resolved.set('input', inputModule);
    resolved.set('body', prelude);
    try {
      assert(step.javascript !== undefined);
      const source = computeCellModuleSource({
        cellName: step.name,
        javascript: step.javascript,
        bodyPreludeUrl: 'body',
        preludeUrlByModule: new Map([['typerion:input', 'input']]),
        moduleUrlByCell: new Map([...this.modules.keys()].map(name => [name, `cell:${name}`])),
        moduleUrlByPackage: new Map(),
        bindings: []
      });
      const module = new SourceTextModule(source, {context: this.context});
      await module.link(specifier => {
        const dependency = resolved.get(specifier);
        assert(dependency, `No module ${specifier}`);
        return dependency;
      });
      await module.evaluate();
      session.endBody();
      // Node types the module namespace as `Object`, though its exports are a string-keyed record.
      const namespace = module.namespace as Readonly<Record<string, unknown>>;
      const controls = session.finish(namespace);
      for (const control of controls) {
        if (control.kind === 'slider') {
          this.choices.set(step.name, control.value);
        }
      }
      this.modules.set(step.name, module);
      this.shownSources.set(step.name, batch.snapshot);
      assert('value' in namespace && typeof namespace.value === 'number');
      this.receive({
        channel: 'typerion-runtime',
        type: 'cell-finished',
        name: step.name,
        runId: batch.id,
        durationMs: 0,
        exports: [{name: 'value', preview: String(namespace.value)}],
        controls,
        controlState: session.acknowledge(),
        display: undefined
      });
      session.releaseBody();
      return 'finished';
    } catch (error) {
      session.endBody();
      this.receive({
        channel: 'typerion-runtime',
        type: 'cell-failed',
        name: step.name,
        runId: batch.id,
        durationMs: 0,
        error: String(error),
        waitingForFile: undefined
      });
      return 'failed';
    }
  }

  async settle(): Promise<void> {
    for (const turn of Array.from({length: DRAIN_TURNS}, (_, index) => index)) {
      const gates = this.gates;
      this.gates = [];
      for (const release of gates) {
        release();
      }
      await new Promise<void>(resolve => setImmediate(resolve));
      if (this.batches.size === 0) {
        return;
      }
      assert(turn < DRAIN_TURNS - 1, 'Queue failed to drain');
    }
  }

  actions: Record<Command['op'], (command: Command) => unknown> = {
    runAll: () => this.run(),
    run: command => this.runCell(command),
    settle: () => this.settle(),
    control: command => this.changeControl(command),
    add: command => this.change(command, this.addCell(command)),
    edit: command => this.change(command, this.editCell(command)),
    move: command => this.change(command, this.moveCell(command)),
    delete: command => this.change(command, this.deleteCell(command))
  };

  async apply(command: Command): Promise<void> {
    await this.actions[command.op](command);
  }

  async runCell(command: Command): Promise<void> {
    const cell = this.notebook.cells[command.target % this.notebook.cells.length];
    if (cell !== undefined && cell.language !== 'md') {
      await this.run(cell.name);
    }
  }

  async changeControl(command: Command): Promise<void> {
    const owner = this.notebook.cells.find(
      candidate =>
        candidate.source === SOURCES[5] &&
        this.state.cells.get(candidate.name)?.controls.some(control => control.kind === 'slider')
    );
    if (owner !== undefined && this.sessions.get(owner.name)?.setControl(0, command.source)) {
      this.choices.set(owner.name, command.source);
      await this.run(owner.name);
    }
  }

  async readTextReadiness(command: Command) {
    const cell = this.notebook.cells[command.target % this.notebook.cells.length];
    if (cell?.language !== 'md' || !['edit', 'move'].includes(command.op)) {
      return undefined;
    }
    await this.settle();
    return this.readiness();
  }

  addCell(command: Command): readonly Cell[] {
    const cells = this.notebook.cells;
    if (cells.length >= MAX_CELLS) {
      return cells;
    }
    const added: Cell = {
      name: `cell-${this.nextName++}`,
      language: 'ts',
      source: SOURCES[command.source]!,
      read: undefined,
      shell: undefined,
      classes: [],
      attributes: []
    };
    return cells.toSpliced(command.target % (cells.length + 1), 0, added);
  }

  editCell(command: Command): readonly Cell[] {
    const cells = this.notebook.cells;
    const cell = cells[command.target % cells.length]!;
    const source = cell.language === 'md' ? `Text ${command.source}.` : SOURCES[command.source]!;
    return cells.map(candidate => (candidate === cell ? {...cell, source} : candidate));
  }

  moveCell(command: Command): readonly Cell[] {
    const cells = this.notebook.cells;
    const cell = cells[command.target % cells.length]!;
    return cells.filter(candidate => candidate !== cell).toSpliced(command.source % cells.length, 0, cell);
  }

  deleteCell(command: Command): readonly Cell[] {
    const cells = this.notebook.cells;
    if (cells.length <= 1) {
      return cells;
    }
    return cells.filter((_, index) => index !== command.target % cells.length);
  }

  async change(command: Command, cells: readonly Cell[]): Promise<void> {
    const before = await this.readTextReadiness(command);
    this.revision += 1;
    this.notebook = {...this.notebook, cells};
    this.state = trackResultSources(this.state, this.notebook.cells);
    if (before !== undefined) {
      const after = await this.readiness();
      // A prose edit or move must not make already-run code appear unrun.
      assert.deepEqual(
        {freshness: after.freshness, unrun: after.unrun},
        {freshness: before.freshness, unrun: before.unrun},
        'Text changed code run readiness'
      );
      this.textChecks += 1;
    }
  }

  checkFreshness(): void {
    for (const [name, snapshot] of this.shownSources) {
      const captured = new Map(snapshot.map(cell => [cell.name, cell]));
      const current = new Map(this.notebook.cells.map(cell => [cell.name, cell]));
      const reached = new Set([name]);
      for (const dependency of reached) {
        for (const imported of listCellImports(captured.get(dependency)?.source ?? '') ?? []) {
          reached.add(imported);
        }
      }
      const hasChanged = [...reached].some(
        dependency =>
          captured.get(dependency)?.source !== current.get(dependency)?.source ||
          captured.get(dependency)?.language !== current.get(dependency)?.language
      );
      // A result must neither hide a changed input nor warn about unchanged captured inputs.
      assert.equal(
        this.state.cells.get(name)?.outdated !== undefined,
        hasChanged,
        `Freshness disagrees for ${name}`
      );
    }
  }

  checkIdle(): void {
    // A drained queue must not leave a cell showing its running indicator.
    assert.equal(this.busy, 'idle');
    assert.equal(
      this.scheduler.has(() => true),
      false
    );
    assert.equal(this.scheduler.readQueued().length, 0);
    for (const cell of this.state.cells.values()) {
      assert.notEqual(cell.status, 'running');
    }
  }

  checkFinal(): void {
    // Run all must not leave outputs belonging to earlier source or input values.
    for (const [name, fresh] of evaluate(this.notebook.cells, this.choices)) {
      const shown = this.state.cells.get(name);
      assert.equal(shown?.status, fresh.status, `Final status for ${name}`);
      if (fresh.status === 'finished') {
        assert.equal(
          Number(shown?.exports.find(entry => entry.name === 'value')?.preview),
          fresh.value,
          `Final value for ${name}`
        );
      }
    }
  }
}

/** Independent semantics for the finite source vocabulary, including failed-input gating. */
function evaluate(cells: readonly Cell[], choices: ReadonlyMap<string, number>) {
  return cells.reduce((values, cell) => {
    if (cell.language === 'md') {
      return values;
    }
    const kind = SOURCES.indexOf(cell.source);
    const inputName = new Map([
      [3, 'a'],
      [4, 'b'],
      [7, 'a'],
      [8, 'control']
    ]).get(kind);
    const input = inputName === undefined ? undefined : values.get(inputName);
    if (inputName !== undefined && input?.status !== 'finished') {
      return values.set(cell.name, {status: 'skipped', value: undefined});
    }
    if (kind === 6) {
      return values.set(cell.name, {status: 'failed', value: undefined});
    }
    const value = computeValue(kind, input?.value, choices, cell.name);
    assert.notEqual(value, undefined);
    return values.set(cell.name, {status: 'finished', value});
  }, new Map<string, {status: string; value: number | undefined}>());
}

function computeValue(
  kind: number,
  input: number | undefined,
  choices: ReadonlyMap<string, number>,
  name: string
): number | undefined {
  const scalar = input ?? 0;
  const controlName = kind === 8 ? 'control' : name;
  const choice = choices.get(controlName) ?? 1;
  return new Map([
    [0, 1],
    [1, 2],
    [2, 1],
    [3, scalar + 1],
    [4, scalar * 2],
    [5, choice],
    [7, scalar + 10],
    [8, choice + 20]
  ]).get(kind);
}
