import {
  BASE_RULES,
  computePandaRules,
  DEEP_IMPORTS,
  FMT_OPTIONS,
  ICON_RULES,
  LINT_OPTIONS,
  LINT_PLUGINS,
  REACT_ARIA_IMPORT,
  REACT_RULES,
  RELATIVE_IMPORTS,
  STAGED
} from '@typerionlabs/config';
import {defineConfig} from 'vite-plus';

/*
 * Constants.
 */

/** Third-party code kept exactly as its upstream ships it, so an update is a plain copy. */
const VENDORED = 'packages/*/src/vendor/**';

const REACT_WORKSPACES = ['packages/ui/**', 'packages/editor/**', 'apps/local/**'];

/** The runtime runs cells and reports what they did. What it reports is drawn by the editor, above it. */
const RUNTIME_DRAWS_NOTHING = {
  group: [
    'react',
    'react/*',
    'react-dom',
    'react-dom/*',
    '@typerionlabs/ui',
    '@typerionlabs/ui/*',
    // Plain data and font files, for a frame that can't read the page's CSS.
    '!@typerionlabs/ui/palette',
    '!@typerionlabs/ui/fonts/*',
    // Frames and the editor must resolve `Mod` identically, without importing components.
    '!@typerionlabs/ui/keyboard-platform',
    '@typerionlabs/editor',
    '@typerionlabs/editor/*'
  ],
  message: 'The runtime draws nothing: React, `ui` and `editor` belong above it.'
};

const EDITOR_SITS_BELOW_APPS = {
  group: [
    '@typerionlabs/local',
    '@typerionlabs/local/*',
    '@typerionlabs/typerion',
    '@typerionlabs/typerion/*',
    // It reads the compiler's files from disk, which a page can't.
    '@typerionlabs/compiler/node'
  ],
  message: 'The editor builds on `format`, `compiler`, `runtime` and `ui`, and runs in the browser.'
};

/**
 * React Aria's trigger shares a module with its tooltip, whose overlay positioning would join every
 * page's first load beside it.
 */
const ARIA_TOOLTIP_TRIGGER = {
  name: 'react-aria-components',
  importNames: ['TooltipTrigger'],
  message: "Use `#/TooltipTrigger.tsx`, which leaves React Aria's tooltip to load when first asked for."
};

/** The runtime's build, which writes the sandbox pages, run first and cached. */
const PAGES_BUILD = '@typerionlabs/runtime#build';

/*
 * Config.
 */

export default defineConfig({
  run: {
    // The runtime's sandbox pages are current because a task's cache keeps only its last run's inputs,
    // so returning to older sources misses and rebuilds, and because a hit leaves its outputs as they
    // stand. Check both in the changelog before any Vite+ upgrade: a change to either serves stale pages.
    cache: true,
    // The local app's tasks, which serve and test the runtime's sandbox pages, built first. They live
    // here because the app's own config loads Panda's design system, which `prepare` builds, and a fresh
    // checkout must load every config that declares tasks before `prepare` can run.
    tasks: {
      'local-dev-server': {command: 'vp dev', cwd: 'apps/local', dependsOn: [PAGES_BUILD], cache: false},
      'local-suites': {command: 'vp test', cwd: 'apps/local', dependsOn: [PAGES_BUILD]}
    }
  },
  staged: STAGED,
  fmt: {
    ...FMT_OPTIONS,
    ignorePatterns: [
      'dist/**',
      '.vite/**',
      'node_modules/**',
      '**/styled-system/**',
      '**/routeTree.gen.ts',
      // Conformance fixtures are byte-exact inputs; formatting them would change what they test.
      'packages/format/conformance/**',
      // A compiler fixture's expected problems sit at its file lines, which formatting could move.
      'packages/compiler/fixtures/*.typerion.md',
      // A library notebook is published as written; formatting it would change its hash and its text.
      'packages/library/src/notebooks/**',
      // A library build is written by `builds:write`, and reformatting it would churn every write.
      'packages/library/src/builds/**',
      // A library record is written by `records:write`, and its figures and tables are named by their hash.
      'packages/library/src/records/**',
      VENDORED
    ]
  },
  lint: {
    plugins: LINT_PLUGINS,
    options: LINT_OPTIONS,
    jsPlugins: [{name: 'typerion', specifier: './tools/config/src/languageLint.ts'}],
    rules: {
      ...BASE_RULES,
      'typerion/no-language-comparison': 'error',
      'no-restricted-imports': ['error', {paths: [REACT_ARIA_IMPORT], patterns: [DEEP_IMPORTS]}]
    },
    ignorePatterns: ['**/styled-system/**', '**/routeTree.gen.ts', VENDORED],
    overrides: [
      {
        files: ['apps/local/e2e/**', '**/*.test.{ts,tsx}'],
        rules: {
          'no-restricted-properties': [
            'error',
            {property: 'waitForTimeout', message: 'Wait for a condition, not a fixed sleep.'}
          ]
        }
      },
      {
        files: ['packages/ui/**'],
        jsPlugins: [{name: '@pandacss/ui', specifier: './packages/ui/oxlint-panda.ts'}],
        rules: computePandaRules('@pandacss/ui')
      },
      {
        // An override replaces the rule's options, so each scope restates the full set.
        files: ['**/src/**'],
        excludeFiles: ['packages/ui/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {paths: [REACT_ARIA_IMPORT], patterns: [RELATIVE_IMPORTS, DEEP_IMPORTS]}
          ]
        }
      },
      {
        files: ['packages/ui/src/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {paths: [ARIA_TOOLTIP_TRIGGER], patterns: [RELATIVE_IMPORTS, DEEP_IMPORTS]}
          ]
        }
      },
      {
        files: ['packages/runtime/src/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {paths: [REACT_ARIA_IMPORT], patterns: [RELATIVE_IMPORTS, DEEP_IMPORTS, RUNTIME_DRAWS_NOTHING]}
          ]
        }
      },
      {
        files: ['packages/editor/src/**'],
        // The ordering model runs the real compiler in Node, without a browser checker worker.
        excludeFiles: ['packages/editor/src/runOrderings.fixture.ts'],
        rules: {
          'no-restricted-imports': [
            'error',
            {paths: [REACT_ARIA_IMPORT], patterns: [RELATIVE_IMPORTS, DEEP_IMPORTS, EDITOR_SITS_BELOW_APPS]}
          ]
        }
      },
      {
        files: ['packages/ui/**'],
        excludeFiles: ['packages/ui/src/**'],
        rules: {'no-restricted-imports': ['error', {patterns: [DEEP_IMPORTS]}]}
      },
      {
        // Tests and stories sit outside Panda's `include` on purpose, since what they render isn't shipped.
        files: ['packages/ui/**/*.test.tsx', 'packages/ui/**/*.stories.tsx'],
        rules: {'@pandacss/ui/file-not-included': 'off'}
      },
      {
        files: ['packages/editor/**'],
        jsPlugins: [{name: '@pandacss/editor', specifier: './packages/editor/oxlint-panda.ts'}],
        rules: computePandaRules('@pandacss/editor')
      },
      {
        files: ['packages/editor/**/*.test.{ts,tsx}', 'packages/editor/**/*.stories.tsx'],
        rules: {'@pandacss/editor/file-not-included': 'off'}
      },
      {
        // Vitest's `ProvidedContext` and `BrowserCommands` merge only with interfaces.
        files: [
          'packages/runtime/globalSetup.ts',
          'packages/editor/src/runtimePage.fixture.tsx',
          'packages/ui/src/theme/fontFaces.test.ts',
          'tools/config/src/testAssetSetup.ts'
        ],
        rules: {'typescript/consistent-type-definitions': 'off'}
      },
      {
        // Vitest's `ProvidedContext` merges only as an interface.
        files: ['packages/editor/src/sandbox.fixture.ts'],
        rules: {'typescript/consistent-type-definitions': ['error', 'interface']}
      },
      {
        files: ['apps/local/**'],
        jsPlugins: [{name: '@pandacss/local', specifier: './apps/local/oxlint-panda.ts'}],
        rules: computePandaRules('@pandacss/local')
      },
      {
        files: ['**/*.tsx'],
        excludeFiles: ['packages/ui/**'],
        plugins: ['react'],
        rules: ICON_RULES
      },
      {
        files: REACT_WORKSPACES,
        plugins: ['react'],
        rules: REACT_RULES
      }
    ]
  }
});
