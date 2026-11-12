import {PROJECT_ROOT} from '#/pythonChecker/pythonProject.ts';
import type {PythonProject} from '#/pythonChecker/pythonProject.ts';
import {formatPythonDataType} from '#/pythonChecker/pythonTypes.ts';
import type {PythonDataType, PythonSharedType, PythonSharedTypes} from '#/types/python.ts';
import {Position} from '#/vendor/ty/ty_wasm.js';
import type {FileHandle, Workspace} from '#/vendor/ty/ty_wasm.js';

/*
 * Types.
 */

type TypeProbe = {
  readonly name: string;
  readonly expression: string;
  readonly expectedPaths: Set<string>;
};

type CheckedType = {
  readonly shared: PythonSharedType;
  readonly probes: ReadonlySet<TypeProbe>;
};

type ProbePlan = {
  readonly byExpression: Map<string, TypeProbe>;
  readonly checked: readonly CheckedType[];
};

/*
 * Constants.
 */

const OWNERS_PATH = `${PROJECT_ROOT}/_shared_type_owners.py`;
const VENDORED_ROOT = 'vendored://stdlib/';
const BUILTINS_PATH = `${VENDORED_ROOT}builtins.pyi`;

/**
 * Native type definitions distinguish authored classes from equal-looking built-in display names.
 * @sideEffect Opens and frees a private query file and native location handles.
 */
export function readOwnedPythonTypes(
  workspace: Workspace,
  project: PythonProject,
  shared: readonly PythonSharedType[]
): PythonSharedTypes {
  if (shared.length === 0) {
    return new Map();
  }
  const plan = computeProbePlan(shared);
  const probes = [...plan.byExpression.values()];
  const imports = ['import builtins as _builtin', ...project.imports];
  const source = [
    ...imports,
    ...probes.map(probe => `${probe.name} = ${probe.expression}`),
    ...probes.map(probe => probe.name),
    ''
  ].join('\n');
  const firstQueryLine = imports.length + probes.length + 1;
  const file = workspace.openFile(OWNERS_PATH, source);
  try {
    const valid = readValidProbes(workspace, file, probes, firstQueryLine);
    const types = new Map<string, Map<string, string>>();
    for (const {shared: entry, probes: required} of plan.checked) {
      if (!checkAreProbesValid(required, valid)) {
        continue;
      }
      const names = types.get(entry.cellName) ?? new Map<string, string>();
      names.set(entry.name, formatPythonDataType(entry.type));
      types.set(entry.cellName, names);
    }
    return types;
  } finally {
    file.free();
  }
}

/*
 * Helpers.
 */

function computeProbePlan(shared: readonly PythonSharedType[]): ProbePlan {
  const byExpression = new Map<string, TypeProbe>();
  const checked = shared.map(entry => {
    const probes = new Set<TypeProbe>();
    addTypeProbes(entry.type, entry.expression, byExpression, probes);
    return {shared: entry, probes};
  });
  return {byExpression, checked};
}

/** @sideEffect Adds the type's native ownership requirements to the shared probe plan. */
function addTypeProbes(
  type: PythonDataType,
  expression: string,
  byExpression: Map<string, TypeProbe>,
  required: Set<TypeProbe>
): void {
  if (type.kind === 'scalar') {
    requireProbe(expression, `${VENDORED_ROOT}${type.origin}.pyi`, byExpression, required);
    return;
  }
  if (type.kind === 'union') {
    for (const member of type.members) {
      addTypeProbes(member, expression, byExpression, required);
    }
    return;
  }
  const owner = type.kind === 'object' ? type.sourcePath : BUILTINS_PATH;
  const root = requireProbe(expression, owner, byExpression, required);
  addContainerProbes(type, root.name, byExpression, required);
}

/** @sideEffect Adds member projections to the shared probe plan. */
function addContainerProbes(
  type: Exclude<PythonDataType, {kind: 'scalar' | 'union'}>,
  root: string,
  byExpression: Map<string, TypeProbe>,
  required: Set<TypeProbe>
): void {
  switch (type.kind) {
    case 'array':
      addTypeProbes(type.element, `_builtin.next(_builtin.iter(${root}))`, byExpression, required);
      return;
    case 'tuple':
      for (let index = 0; index < type.elements.length; index += 1) {
        const element = type.elements[index];
        if (element !== undefined) {
          addTypeProbes(element, `${root}[${index}]`, byExpression, required);
        }
      }
      return;
    case 'dictionary':
      addTypeProbes(type.key, `_builtin.next(_builtin.iter(${root}))`, byExpression, required);
      addTypeProbes(type.value, `_builtin.next(_builtin.iter(${root}.values()))`, byExpression, required);
      return;
    case 'object':
      for (const field of type.fields) {
        addTypeProbes(field.type, `${root}[${JSON.stringify(field.name)}]`, byExpression, required);
      }
  }
}

/**
 * `expectedPath` is the file that must define the expression's type.
 * @sideEffect Associates an expression's native origins with its dependent shared types.
 */
function requireProbe(
  expression: string,
  expectedPath: string,
  byExpression: Map<string, TypeProbe>,
  required: Set<TypeProbe>
): TypeProbe {
  let probe = byExpression.get(expression);
  if (probe === undefined) {
    probe = {name: `_probe_${byExpression.size}`, expression, expectedPaths: new Set()};
    byExpression.set(expression, probe);
  }
  probe.expectedPaths.add(expectedPath);
  required.add(probe);
  return probe;
}

/** @sideEffect Queries native type definitions and frees every returned location. */
function readValidProbes(
  workspace: Workspace,
  file: FileHandle,
  probes: readonly TypeProbe[],
  firstLine: number
): ReadonlySet<TypeProbe> {
  const valid = new Set<TypeProbe>();
  for (const [index, probe] of probes.entries()) {
    // The native call consumes `Position`, unlike the location handles it returns.
    const locations = workspace.gotoTypeDefinition(file, new Position(firstLine + index, 1));
    try {
      if (locations.length > 0 && locations.every(location => probe.expectedPaths.has(location.path))) {
        valid.add(probe);
      }
    } finally {
      for (const location of locations) {
        location.free();
      }
    }
  }
  return valid;
}

function checkAreProbesValid(required: ReadonlySet<TypeProbe>, valid: ReadonlySet<TypeProbe>): boolean {
  for (const probe of required) {
    if (!valid.has(probe)) {
      return false;
    }
  }
  return true;
}
