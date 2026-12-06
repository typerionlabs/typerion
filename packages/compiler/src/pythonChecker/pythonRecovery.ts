import {REVEAL_PATH} from '#/pythonChecker/pythonProject.ts';
import type {PythonProject} from '#/pythonChecker/pythonProject.ts';
import type {SourceProblem} from '#/types/compile.ts';
import type {PythonCheckRecovery} from '#/types/python.ts';

/*
 * Constants.
 */

const CHECK_UNAVAILABLE = "Typerion couldn't check this cell. That's a bug in Typerion, not in the cell.";
const NO_PROBLEMS: readonly SourceProblem[] = [];

/*
 * Helpers.
 */

/** Unavailable cells expose only opaque exports, so their native queries cannot poison other cells. */
export function computeRecoveredPythonProject(
  project: PythonProject,
  recovery: PythonCheckRecovery | undefined
): PythonProject {
  if (recovery === undefined) {
    return project;
  }
  const unavailable = new Set(Object.keys(recovery).filter(cell => recovery[cell] === 'unavailable'));
  const paths = new Set(
    [...project.sourcePathByCell].filter(([cell]) => unavailable.has(cell)).map(([, path]) => path)
  );
  const files = new Map(project.files);
  for (const [cell, path] of project.sourcePathByCell) {
    if (!unavailable.has(cell)) {
      continue;
    }
    const names = [...project.sharedNames.values()]
      .filter(shared => shared.cellName === cell)
      .map(shared => shared.name);
    files.set(
      path,
      [
        'from typing import Any',
        ...names.map(name => `${name}: Any`),
        `__all__ = ${JSON.stringify(names)}`,
        ''
      ].join('\n')
    );
  }
  const sharedNames = new Map(
    [...project.sharedNames].filter(([, shared]) => !unavailable.has(shared.cellName))
  );
  const typedDicts = project.typedDicts.filter(dict => !paths.has(dict.sourcePath));
  const probeLines = new Set(typedDicts.flatMap(dict => dict.fields.map(field => field.line)));
  files.set(
    REVEAL_PATH,
    (files.get(REVEAL_PATH) ?? '')
      .split('\n')
      .map((line, index) => {
        if (!line.startsWith('reveal_type(') || sharedNames.has(index + 1) || probeLines.has(index + 1)) {
          return line;
        }
        return '';
      })
      .join('\n')
  );
  return {
    ...project,
    files,
    recovery,
    sharedNames,
    typedDicts,
    sourcePathByCell: new Map([...project.sourcePathByCell].filter(([cell]) => !unavailable.has(cell)))
  };
}

export function describePythonUnavailable(project: PythonProject): readonly SourceProblem[] {
  if (project.recovery === undefined) {
    return NO_PROBLEMS;
  }
  return Object.entries(project.recovery).flatMap(([cell, mode]): readonly SourceProblem[] =>
    mode === 'unavailable'
      ? [{cell, span: undefined, severity: 'info', code: 'ty-check-unavailable', message: CHECK_UNAVAILABLE}]
      : []
  );
}
