/*
 * Types.
 */

export type GateStep = {
  readonly phase: 'prerequisite' | 'proof';
  readonly name: string;
  readonly command: readonly [string, ...string[]];
  readonly why: string;
};

/*
 * Constants.
 */

const WORKSPACES: Record<string, string> = {
  check: 'packages/check',
  compiler: 'packages/compiler',
  editor: 'packages/editor',
  format: 'packages/format',
  library: 'packages/library',
  'library-builds': 'tools/library-builds',
  local: 'apps/local',
  python: 'packages/python',
  run: 'packages/run',
  runtime: 'packages/runtime',
  storybook: 'tools/storybook',
  typerion: 'packages/typerion',
  ui: 'packages/ui'
};

/** Behavioral consumers, including test fixtures and generated reader pages. */
const CONSUMERS: Record<string, readonly string[]> = {
  check: ['check'],
  compiler: ['compiler', 'check', 'library', 'runtime', 'editor', 'run', 'library-builds', 'local'],
  editor: ['editor', 'run', 'library-builds', 'local'],
  format: Object.keys(WORKSPACES),
  library: ['library', 'check', 'run', 'library-builds', 'local'],
  'library-builds': ['library-builds', 'local'],
  local: ['local', 'typerion'],
  python: ['python', 'compiler', 'check', 'library', 'runtime', 'editor', 'run', 'library-builds', 'local'],
  run: ['run', 'library-builds', 'local'],
  runtime: ['runtime', 'editor', 'run', 'library-builds', 'local', 'typerion'],
  storybook: ['storybook', 'ui', 'editor'],
  typerion: ['typerion'],
  ui: ['ui', 'editor', 'run', 'library-builds', 'local']
};

const BUILT_SPECS = ['firstLoad', 'largeNotebook', 'servers', 'layoutStability'];
const REGRESSION_SPECS = ['notebookImports', 'refusedStorage', 'accessibility', 'startupProgress'];
const STATIC_STEPS: readonly GateStep[] = [
  script('check', 'Format, lint and typecheck every workspace.', 'prerequisite'),
  script('comment-fmt:check', 'Check comment formatting.', 'prerequisite'),
  {
    phase: 'prerequisite',
    name: 'scripts',
    command: ['bun', 'run', '--cwd', 'tools/repo', 'test', 'src/readmeScripts.test.ts'],
    why: 'Keep the documented script contract checked even for documentation-only changes.'
  },
  script('fallow:audit', 'Reject dead code, duplicates and excess complexity.', 'prerequisite')
];

/*
 * Helpers.
 */

/** Selects a conservative shadow gate. Unknown boundaries select the complete matrix. */
export function computeGatePlan(files: readonly string[]): readonly GateStep[] {
  const reasons = files.map(file => ({
    file,
    workspace: file.startsWith('apps/local/e2e/') ? undefined : readWorkspace(file),
    full: readFullReason(file)
  }));
  const full = reasons.find(reason => reason.full !== undefined);
  const spine: readonly GateStep[] = [
    workspaceStep('local', ['src/readerEntry.test.ts'], 'Keep the reader import boundary.'),
    builtStep(
      ['e2e/firstLoad.spec.ts', 'e2e/layoutStability.spec.ts'],
      'Always check built first-load and loading geometry before package matrices, independently of development e2e.'
    ),
    e2eStep(
      'e2e:guards',
      REGRESSION_SPECS.map(name => `e2e/${name}.spec.ts`),
      'desktop',
      'Always keep native constants precision, storage refusal, light/dark accessibility and loading guards.'
    )
  ];
  const setup: GateStep = {
    phase: 'prerequisite',
    name: 'runtime:build',
    command: ['bun', 'run', '--cwd', 'packages/runtime', 'build'],
    why: 'Consumers read the runtime’s generated pages.'
  };
  if (full !== undefined) {
    return [
      ...STATIC_STEPS,
      setup,
      ...spine,
      script('test', `${full.file}: ${full.full}`),
      e2eStep('e2e:dev', [], undefined, 'Run every functional development project.'),
      builtStep([], 'Run every built-app case even when development e2e fails.'),
      script('test:timing', 'Cross-cutting changes also select the separate serial timing lane.')
    ];
  }
  const changedWorkspaces = unique(reasons.flatMap(reason => reason.workspace ?? []));
  const packages = unique(changedWorkspaces.flatMap(workspace => CONSUMERS[workspace] ?? []));
  const paletteConsumers = files.some(file => /^packages\/ui\/(?:fonts\/|src\/palette\.ts$)/.test(file))
    ? ['runtime']
    : [];
  const packageSteps = unique([...packages, ...paletteConsumers]).map(workspace =>
    workspaceStep(workspace, [], `Changed ${changedWorkspaces.join(', ')} and its behavioral consumers.`)
  );
  const changedSpecs = files.filter(file => /^apps\/local\/e2e\/.*\.spec\.ts$/.test(file));
  const appSteps = selectAppSteps(packages, changedSpecs);
  return [...STATIC_STEPS, setup, ...spine, ...packageSteps, ...appSteps];
}

function readWorkspace(file: string): string | undefined {
  return Object.entries(WORKSPACES).find(([, directory]) => file.startsWith(`${directory}/`))?.[0];
}

function readFullReason(file: string): string | undefined {
  if (/(?:^|\/)(?:package\.json|bun\.lockb?)$/.test(file)) {
    return 'Dependency or lockfile changes reach every consumer.';
  }
  if (/^(?:tools\/(?:config|repo)\/|\.github\/)/.test(file)) {
    return 'Shared execution tooling reaches every suite.';
  }
  if (file.startsWith('apps/local/e2e/') && !file.endsWith('.spec.ts')) {
    return 'The application test harness reaches every e2e case.';
  }
  if (/^(?:[^/]+\.md$|LICENSE[^/]*$|docs\/)/.test(file)) {
    return undefined;
  }
  if (readWorkspace(file) === undefined) {
    return 'An unmapped or root configuration boundary selects everything.';
  }
  if (/(?:^|\/)(?:vite|playwright|panda|tsconfig)[^/]*\.(?:ts|json|jsonc)$/.test(file)) {
    return 'Build and project membership changes select everything.';
  }
  return undefined;
}

function selectAppSteps(packages: readonly string[], changedSpecs: readonly string[]): readonly GateStep[] {
  if (packages.includes('local')) {
    return [
      e2eStep(
        'e2e:dev',
        [],
        undefined,
        'A changed application dependency can affect any editor or reader flow.'
      )
    ];
  }
  return changedSpecs.map(file => {
    const shortPath = file.slice('apps/local/'.length);
    const isBuilt = BUILT_SPECS.some(name => shortPath === `e2e/${name}.spec.ts`);
    if (isBuilt) {
      return builtStep(
        [shortPath, '--repeat-each', '2'],
        'Exercise the changed built spec twice, without retries.'
      );
    }
    return e2eStep(
      `e2e:${shortPath}`,
      [shortPath, '--repeat-each', '2'],
      undefined,
      'Exercise the changed spec twice in every configured project, without retries.'
    );
  });
}

function workspaceStep(workspace: string, args: readonly string[], why: string): GateStep {
  const directory = WORKSPACES[workspace];
  if (directory === undefined) {
    throw new Error(`No test workspace is mapped for ${workspace}.`);
  }
  return {
    phase: 'proof',
    name: `test:${workspace}`,
    command: ['bun', 'run', '--cwd', directory, 'test', ...args],
    why
  };
}

function e2eStep(name: string, args: readonly string[], project: string | undefined, why: string): GateStep {
  return {
    phase: 'proof',
    name,
    command: [
      'bun',
      'run',
      '--cwd',
      'apps/local',
      'e2e',
      ...args,
      ...(project === undefined ? [] : ['--project', project])
    ],
    why
  };
}

function builtStep(args: readonly string[], why: string): GateStep {
  return {
    phase: 'proof',
    name: 'e2e:built',
    command: ['bun', 'run', '--cwd', 'apps/local', 'e2e:built', ...args],
    why
  };
}

function script(name: string, why: string, phase: GateStep['phase'] = 'proof'): GateStep {
  return {phase, name, command: ['bun', 'run', name], why};
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}
