import {afterEach, expect, test} from 'vite-plus/test';

import {disposers, readExport, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';
import type {RunCell, RunLoading} from '#/schemas/messages.ts';

const ENGINE_TIMEOUT_MS = 90_000;
const CASES: readonly {
  readonly language: 'Python' | 'R' | 'Lua';
  readonly cell: RunCell;
  readonly answer: string;
}[] = [
  {
    language: 'Python',
    cell: {
      name: 'first',
      language: 'python',
      source:
        'import pandas as pd\nanswer = int(pd.DataFrame({"x": [1, 2, 3]}).x.sum())\n__all__ = ["answer"]'
    },
    answer: '6'
  },
  {
    language: 'R',
    cell: {name: 'first', language: 'r', source: "library(ggplot2)\n#' @export\nanswer <- sum(1:3)"},
    answer: '6'
  },
  {language: 'Lua', cell: {name: 'first', language: 'lua', source: 'return {answer=42}'}, answer: '42'}
];

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

for (const {language, cell, answer} of CASES) {
  test(
    `${language} reports owned cold phases and no preparation on a warm run`,
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [cell]);
      expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      expect(runtime.messages.flatMap(message => readExport(message, 'first', 'answer') ?? [])).toEqual([
        answer
      ]);
      const loading = runtime.messages.flatMap(message => (message.type === 'cell-loading' ? [message] : []));
      expect(loading.every(message => message.name === 'first' && message.runId === loading[0].runId)).toBe(
        true
      );
      const phases = loading.map(message => message.loading);
      expect(phases.slice(0, 2)).toEqual([
        {phase: 'engine-download', language},
        {phase: 'engine-start', language}
      ]);
      expect(phases.at(-1)).toEqual({phase: 'executing'});
      if (language === 'Python') {
        expect(phases).toContainEqual({phase: 'packages', names: ['pandas', 'pyodide-http']});
      }
      if (language === 'R') {
        expect(phases).toContainEqual({phase: 'packages', names: ['ggplot2']});
        const archives = phases.filter(
          (phase): phase is Extract<RunLoading, {readonly installed: number}> => 'installed' in phase
        );
        expect(archives.slice(0, 2)).toEqual([
          {phase: 'archive-download', name: 'ggplot2', installed: 0},
          {phase: 'archive-install', name: 'ggplot2', installed: 0}
        ]);
        expect(archives.every((phase, index) => phase.installed === Math.floor(index / 2))).toBe(true);
      }
      expect(runtime.messages.filter(message => message.type === 'cell-log')).toEqual([]);
      const boundary = runtime.messages.length;
      await runAndWait(runtime, [cell]);
      expect(
        runtime.messages
          .slice(boundary)
          .filter(message => message.type === 'cell-loading' && message.loading.phase !== 'executing')
      ).toEqual([]);
    },
    ENGINE_TIMEOUT_MS
  );
}
