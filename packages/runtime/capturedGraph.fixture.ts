import {buildNotebook} from '@typerionlabs/compiler';
import type {BuiltNotebook, CompileTools} from '@typerionlabs/compiler';
import {computePublishedNotebookHash, readNotebookFile} from '@typerionlabs/format';
import type {Notebook, PublishedNotebookSnapshot} from '@typerionlabs/format';
import {listTypeScriptImports} from '@typerionlabs/format/cells';

import type {RunDependencies} from '#/schemas/capturedGraph.ts';
import type {RunCell} from '#/schemas/messages.ts';

export type CapturedGraphFixture = {
  readonly cells: readonly RunCell[];
  readonly packages: Readonly<Record<string, string>>;
  readonly dependencies: RunDependencies;
};

type ScriptRunCell = Extract<RunCell, {readonly javascript: string}>;
type CompiledDependencies = NonNullable<BuiltNotebook['dependencies']>;
type CompiledOwner = CompiledDependencies['notebooks'][number];

const A = 'typerion:@runtime/a';
const B = 'typerion:@runtime/b';

function notebook(source: string): Notebook {
  const result = readNotebookFile(source);
  if (result.notebook === undefined) {
    throw new Error(`Graph fixture does not read: ${JSON.stringify(result.problems)}`);
  }
  return result.notebook;
}

async function publish(source: string): Promise<PublishedNotebookSnapshot> {
  return {source, manifest: [], sha256: await computePublishedNotebookHash(source, [])};
}

function imports(javascript: string): readonly string[] {
  const parsed = listTypeScriptImports(javascript);
  if (parsed === undefined) {
    throw new Error('Graph fixture emitted JavaScript could not be parsed.');
  }
  return parsed.map(entry => entry.specifier);
}

function builtInModules(
  modules: ReadonlyMap<string, string> | undefined
): Readonly<Record<string, string>> | undefined {
  if (modules === undefined) {
    return undefined;
  }
  return Object.fromEntries(modules);
}

function lock(pins: Readonly<Record<string, string>>): string {
  const entries = Object.entries(pins).map(
    ([name, hash]) => `${JSON.stringify(name)} = ${JSON.stringify(hash)}`
  );
  return `\n\`\`\`toml {.lock}\n[imports]\n${entries.join('\n')}\n\`\`\`\n`;
}

/** @sideEffect Compiles the real publication graph with the shared compiler session. */
export async function buildCapturedGraphFixture(tools: CompileTools): Promise<CapturedGraphFixture> {
  const base = await publish(`---\ntyperion: 1\n---\n
\`\`\`ts {#unused}
throw new Error('unreachable publication cell');
\`\`\`

\`\`\`ts {#base}
export function named() { return 41; }
export default function direct() { return 1; }
\`\`\`
`);
  const middle = await publish(`---\ntyperion: 1\n---\n
\`\`\`ts {#middle}
export {named, default} from '${B}';
\`\`\`
${lock({[B]: base.sha256})}`);
  const source = `---\ntyperion: 1\n---\n
\`\`\`ts {#root}
import direct, {named} from '${A}';
import directB, {named as namedB} from '${B}';
export const answer = named() + direct();
export const sameNamed = named === namedB;
export const sameDefault = direct === directB;
\`\`\`
${lock({[A]: middle.sha256, [B]: base.sha256})}`;
  return buildGraph(
    tools,
    source,
    new Map([
      [A, middle],
      [B, base]
    ])
  );
}

/** @sideEffect Compiles both revisions against immutable publication snapshots in sequence. */
export async function buildReplacementFixtures(
  tools: CompileTools
): Promise<readonly [CapturedGraphFixture, CapturedGraphFixture]> {
  const first = await publish(`---\ntyperion: 1\n---\n
\`\`\`ts {#shared}
export const value = 10;
\`\`\`
`);
  const replacement = await publish(`---\ntyperion: 1\n---\n
\`\`\`ts {#shared}
export const value = 20;
\`\`\`
`);
  const other = await publish(`---\ntyperion: 1\n---\n
\`\`\`ts {#shared}
export const value = 3;
\`\`\`
`);
  const root = (hash: string) => `---\ntyperion: 1\n---\n
\`\`\`ts {#root}
import {value as a} from '${A}';
import {value as b} from '${B}';
export const total = a + b;
\`\`\`

\`\`\`ts {#left}
import {value} from '${A}';
export const left = value;
\`\`\`

\`\`\`ts {#right}
import {value} from '${A}';
export const right = value;
\`\`\`
${lock({[A]: hash, [B]: other.sha256})}`;
  const before = await buildGraph(
    tools,
    root(first.sha256),
    new Map([
      [A, first],
      [B, other]
    ])
  );
  const after = await buildGraph(
    tools,
    root(replacement.sha256),
    new Map([
      [A, replacement],
      [B, other]
    ])
  );
  return [before, after];
}

/** @sideEffect Compiles the data, input and SQL publication with the shared compiler session. */
export async function buildSqlGraphFixture(tools: CompileTools): Promise<CapturedGraphFixture> {
  const child = await publish(`---\ntyperion: 1\n---\n
\`\`\`csv {#data}
value
1
3
\`\`\`

\`\`\`ts {#controls}
import {slider} from 'typerion:input';
export const threshold = slider({min: 0, max: 3, step: 1, value: 0});
\`\`\`

\`\`\`sql {#chosen columns="value:number"}
select value from cell.data where value > $cell.controls.threshold order by value
\`\`\`

\`\`\`ts {#result}
import {rows} from 'cell:chosen';
export const values = rows.map(row => row.value).join(',');
\`\`\`
`);
  const stable = await publish(`---\ntyperion: 1\n---\n
\`\`\`ts {#stable}
export function original() { return 5; }
export function checkIsOriginal(value: typeof original) { return value === original; }
\`\`\`
`);
  const source = `---\ntyperion: 1\n---\n
\`\`\`ts {#root}
import {values} from '${A}';
import {original, checkIsOriginal} from '${B}';
export {values};
export const same = checkIsOriginal(original);
\`\`\`
${lock({[A]: child.sha256, [B]: stable.sha256})}`;
  return buildGraph(
    tools,
    source,
    new Map([
      [A, child],
      [B, stable]
    ])
  );
}

/** @sideEffect Resolves and compiles the owners' real lock-pinned React packages. */
export async function buildReactGraphFixture(tools: CompileTools): Promise<CapturedGraphFixture> {
  const child = await publish(`---\ntyperion: 1\n---\n
\`\`\`ts {#child}
import {useEffect, version} from 'react';
import {mount} from 'typerion:react';
function Panel() {
  useEffect(() => { console.log('child hook ' + version); }, []);
  return <p>child</p>;
}
mount(<Panel />);
export const childVersion = version;
\`\`\`

\`\`\`html {for=child}
<div data-view></div>
\`\`\`

\`\`\`toml {.lock}
[npm]
react = "18.0.0"
react-dom = "18.0.0"
\`\`\`
`);
  const source = `---\ntyperion: 1\n---\n
\`\`\`ts {#root}
import {useEffect, version} from 'react';
import {mount} from 'typerion:react';
import {childVersion} from '${A}';
function Panel() {
  useEffect(() => { console.log('root hook ' + version); }, []);
  return <p>root</p>;
}
mount(<Panel />);
export {childVersion};
export const rootVersion = version;
\`\`\`

\`\`\`html {for=root}
<div data-view></div>
\`\`\`

\`\`\`toml {.lock}
[npm]
react = "19.2.0"
react-dom = "19.2.0"
[imports]
${JSON.stringify(A)} = ${JSON.stringify(child.sha256)}
\`\`\`
`;
  return buildGraph(tools, source, new Map([[A, child]]));
}

/** @sideEffect Compiles a publication whose asynchronous body releases on a host message. */
export async function buildAsyncGraphFixture(tools: CompileTools): Promise<CapturedGraphFixture> {
  const child = await publish(`---\ntyperion: 1\n---\n
\`\`\`ts {#delayed}
await new Promise<void>(resolve => {
  globalThis.addEventListener('message', event => {
    if (event.data === 'release-captured-fixture') { resolve(); }
  });
  globalThis.parent.postMessage('captured-fixture-waiting', '*');
});
export const value = 17;
\`\`\`
`);
  const source = `---\ntyperion: 1\n---\n
\`\`\`ts {#root}
import {value} from '${A}';
export const answer = value;
\`\`\`
${lock({[A]: child.sha256})}`;
  return buildGraph(tools, source, new Map([[A, child]]));
}

/**
 * Compiles a publication whose function makes a control, called at four moments. `slow` holds its body
 * open until both of its neighbours' callbacks have run, which wait for it, so no timing decides them.
 * @sideEffect Compiles the publication with the shared compiler session.
 */
export async function buildControlGraphFixture(tools: CompileTools): Promise<CapturedGraphFixture> {
  const child = await publish(`---\ntyperion: 1\n---\n
\`\`\`ts {#maker}
import {slider} from 'typerion:input';
export function amount(value: number) {
  return slider({label: 'Amount', min: 0, max: 10, step: 1, value});
}
\`\`\`
`);
  const shared = 'const shared = globalThis as unknown as {open?: boolean; fired?: number; done?: boolean};';
  const later = (call: string, when: 'open' | 'done') =>
    `${shared}
const attempt = () => {
  if (shared.${when} !== true) {
    setTimeout(attempt, 5);
    return;
  }
  try {
    ${call};
    console.log('made');
  } catch (error) {
    console.log(String(error));
  }
  shared.fired = (shared.fired ?? 0) + 1;
};
setTimeout(attempt, 0);`;
  const source = `---\ntyperion: 1\n---\n
\`\`\`ts {#after-await}
import {amount} from '${A}';
await new Promise(resolve => setTimeout(resolve, 5));
export const level = amount(5);
export const seen = level.get();
\`\`\`

\`\`\`ts {#late-import}
import {amount} from '${A}';
${later('amount(1)', 'done')}
export const scheduled = 1;
\`\`\`

\`\`\`ts {#late-root}
import {slider} from 'typerion:input';
${later("slider({label: 'Own', min: 0, max: 1, step: 1, value: 0})", 'open')}
export const scheduled = 1;
\`\`\`

\`\`\`ts {#exposure}
import {amount} from '${A}';
${later('amount(2)', 'open')}
export const scheduled = 1;
\`\`\`

\`\`\`ts {#slow}
${shared}
shared.open = true;
await new Promise<void>(resolve => {
  const wait = () => ((shared.fired ?? 0) >= 2 ? resolve() : setTimeout(wait, 5));
  wait();
});
shared.open = false;
setTimeout(() => {
  shared.done = true;
}, 0);
export const done = 1;
\`\`\`
${lock({[A]: child.sha256})}`;
  return buildGraph(tools, source, new Map([[A, child]]));
}

async function buildGraph(
  tools: CompileTools,
  source: string,
  snapshots: ReadonlyMap<string, PublishedNotebookSnapshot>
): Promise<CapturedGraphFixture> {
  const root = notebook(source);
  const result = await buildNotebook(tools, root, async specifier => {
    const snapshot = snapshots.get(specifier);
    if (snapshot === undefined) {
      return {kind: 'missing'};
    }
    return {kind: 'notebook', snapshot};
  });
  if (
    result.built === undefined ||
    result.built.dependencies === undefined ||
    result.packageFailures.length > 0
  ) {
    throw new Error(
      `Graph fixture does not build: ${JSON.stringify(result.problems)} ${JSON.stringify(result.packageFailures)}`
    );
  }
  const graph = result.built.dependencies;
  const cells = readRootCells(root, result.built);
  return {
    cells,
    packages: Object.fromEntries(result.built.moduleUrlByPackage),
    dependencies: readRunDependencies(graph, cells)
  };
}

function readAliasTargets(graph: CompiledDependencies): ReadonlyMap<string, string> {
  const aliasTargets = new Map(graph.imports);
  for (const owner of graph.notebooks) {
    for (const [specifier, target] of owner.imports) {
      aliasTargets.set(specifier, target);
    }
  }
  return aliasTargets;
}

function readCapturedModules(graph: CompiledDependencies): RunDependencies['modules'] {
  const aliasTargets = readAliasTargets(graph);
  const modules: RunDependencies['modules'][number][] = [];
  for (const [specifier, javascript] of graph.javascriptByModule) {
    const alias = aliasTargets.get(specifier);
    if (alias !== undefined && alias !== specifier) {
      continue;
    }
    modules.push({specifier, javascript, imports: imports(javascript)});
  }
  return modules;
}

function readRootCells(root: Notebook, built: BuiltNotebook): readonly ScriptRunCell[] {
  return root.cells.map((cell): ScriptRunCell => {
    const javascript = built.javascriptByCell.get(cell.name);
    if (javascript === undefined) {
      throw new Error(`Graph fixture root cell ${cell.name} has no JavaScript.`);
    }
    if (cell.language === 'sql') {
      return {name: cell.name, javascript, viewShell: cell.shell, language: 'sql'};
    }
    return {name: cell.name, javascript, viewShell: cell.shell};
  });
}

function readRunDependencies(graph: CompiledDependencies, cells: readonly ScriptRunCell[]): RunDependencies {
  return {
    imports: Object.fromEntries(graph.imports),
    importsByCell: Object.fromEntries(cells.map(cell => [cell.name, imports(cell.javascript)])),
    modules: readCapturedModules(graph),
    notebooks: graph.notebooks.map(owner => ({
      specifier: owner.specifier,
      sha256: owner.snapshot.sha256,
      entryModule: owner.entryModule,
      cells: [...owner.moduleByCell].map(([name, module]) => readDependencyCell(owner, name, module)),
      imports: Object.fromEntries(owner.imports),
      moduleUrlByPackage: Object.fromEntries(owner.moduleUrlByPackage),
      moduleByBuiltIn: builtInModules(owner.moduleByBuiltIn)
    }))
  };
}

function readDependencyCell(
  owner: CompiledOwner,
  name: string,
  module: string
): RunDependencies['notebooks'][number]['cells'][number] {
  const cell = readScriptCell(owner.notebook, name);
  if (cell.language === 'sql') {
    return {module, cell: {name, viewShell: cell.shell}, language: 'sql'};
  }
  return {module, cell: {name, viewShell: cell.shell}};
}

function readScriptCell(owner: Notebook, name: string) {
  const cell = owner.cells.find(candidate => candidate.name === name);
  if (cell === undefined || cell.language === 'py' || cell.language === 'r') {
    throw new Error(`Graph fixture dependency cell ${name} is missing or native.`);
  }
  return cell;
}
