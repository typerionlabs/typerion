import {describePackageFailure} from '@typerionlabs/format';
import type {Cell} from '@typerionlabs/format';

/** Captured failures keep the comparison available without breaking a real connection or package. */
export const CAPTURED_HINTS: readonly {
  readonly name: string;
  readonly language: Cell['language'];
  readonly source: string;
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly origin: string;
}[] = [
  {
    name: 'package-connection',
    language: 'ts',
    source: "import {sum} from 'd3-array';",
    severity: 'error',
    message: describePackageFailure({
      name: 'd3-array',
      version: '3.2.4',
      source: 'esm.sh',
      reason: undefined,
      recovery: 'run-cell'
    }),
    origin: 'packages/format/src/packageFailure.ts'
  },
  {
    name: 'package-version',
    language: 'py',
    source: 'import numpy',
    severity: 'error',
    message: describePackageFailure({
      name: 'numpy',
      version: '2.2.5',
      source: 'PyPI',
      reason: undefined,
      recovery: 'change-pin'
    }),
    origin: 'packages/format/src/packageFailure.ts'
  },
  {
    name: 'runtime-package-connection',
    language: 'r',
    source: 'library(ggplot2)',
    severity: 'error',
    message: describePackageFailure({
      name: 'ggplot2',
      version: undefined,
      source: "webR's build of CRAN",
      reason: undefined,
      recovery: 'retry-runtime'
    }),
    origin: 'packages/format/src/packageFailure.ts'
  },
  {
    name: 'package-untyped',
    language: 'ts',
    source: "import data from 'example-data';",
    severity: 'warning',
    message:
      '`example-data` has no type declarations. Its values have type `any`, so the checker can’t catch mistakes in how this cell uses them.',
    origin: 'packages/compiler/src/npmPackages.ts'
  },
  {
    name: 'package-types-too-large',
    language: 'ts',
    source: "import data from 'example-data';",
    severity: 'warning',
    message:
      'The type declarations for `example-data` are too large to check. Its values have type `any`, so the checker can’t catch mistakes in how this cell uses them.',
    origin: 'packages/compiler/src/npmPackages.ts'
  },
  {
    name: 'package-types-incomplete',
    language: 'ts',
    source: "import data from 'example-data';",
    severity: 'warning',
    message:
      'The type declarations for `example-data` are too large to check completely. Some of its types may be missing or `any`.',
    origin: 'packages/compiler/src/npmPackages.ts'
  },
  {
    name: 'r-code-notebook',
    language: 'ts',
    source: "import {fit_line} from 'typerion:lab/fits';",
    severity: 'error',
    message:
      '`fit_line` in typerion:lab/fits is R code or an R object, such as a function or a model, and only data crosses between R and TypeScript. Import a value it shares instead, or call it from an R cell.',
    origin: 'packages/compiler/src/nativeCodeImports.ts'
  },
  {
    name: 'dot-live-value',
    language: 'md',
    source: '```dot\ndigraph { ${cell.name} -> b }\n```',
    severity: 'error',
    message: 'Live DOT values work only inside quoted text labels: label, xlabel, headlabel or taillabel.',
    origin: 'packages/format/src/textPreparation.ts'
  },
  {
    name: 'mermaid-live-value',
    language: 'md',
    source: '```mermaid\nflowchart TD\n${cell.name} --> b\n```',
    severity: 'error',
    message: 'Live Mermaid values work in plain quoted flowchart node labels, as in name["${…}"].',
    origin: 'packages/format/src/textPreparation.ts'
  },
  {
    name: 'mermaid-label',
    language: 'md',
    source: '```mermaid\nflowchart TD\na["${cell.label}"]\n```',
    severity: 'error',
    message: 'Mermaid can’t safely display this label text. Use a DOT label instead.',
    origin: 'packages/editor/src/textTemplate.ts'
  },
  {
    name: 'dot-syntax',
    language: 'md',
    source: '```dot\ndigraph { a -> }\n```',
    severity: 'error',
    message: 'Graphviz can’t read line 1 of this diagram.',
    origin: 'packages/editor/src/dotRender.ts'
  },
  {
    name: 'dot-attributes',
    language: 'md',
    source: '```dot\ndigraph { a -> b }\n```',
    severity: 'error',
    message: 'Graphviz can’t draw this diagram. Check its syntax and attributes.',
    origin: 'packages/editor/src/dotRender.ts'
  },
  {
    name: 'mermaid-syntax',
    language: 'md',
    source: '```mermaid\nflowchart TD\na -->\n```',
    severity: 'error',
    message: 'Mermaid can’t read line 2 of this diagram.',
    origin: 'packages/editor/src/mermaidDrawing.ts'
  },
  {
    name: 'mermaid-diagram-type',
    language: 'md',
    source: '```mermaid\nnot-a-diagram\n```',
    severity: 'error',
    message: 'Mermaid can’t draw this diagram. Check its diagram type and syntax.',
    origin: 'packages/editor/src/mermaidDrawing.ts'
  },
  {
    name: 'mermaid-connection',
    language: 'md',
    source: '```mermaid\nflowchart TD\na --> b\n```',
    severity: 'error',
    message: 'Mermaid couldn’t load what this diagram needs. Reload the page to try again.',
    origin: 'packages/editor/src/mermaidDrawing.ts'
  },
  {
    name: 'diagram-check-unavailable',
    language: 'md',
    source: '```dot\ndigraph { a -> b }\n```',
    severity: 'error',
    message: 'The diagram check couldn’t run. Edit the notebook or reload the page to try again.',
    origin: 'packages/editor/src/diagramChecks.ts'
  }
];
