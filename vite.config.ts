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

const REACT_WORKSPACES = ['packages/ui/**', 'apps/local/**'];

/*
 * Config.
 */

export default defineConfig({
  run: {
    cache: true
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
      VENDORED
    ]
  },
  lint: {
    plugins: LINT_PLUGINS,
    options: LINT_OPTIONS,
    rules: {
      ...BASE_RULES,
      'no-restricted-imports': ['error', {paths: [REACT_ARIA_IMPORT], patterns: [DEEP_IMPORTS]}]
    },
    ignorePatterns: ['**/styled-system/**', '**/routeTree.gen.ts', VENDORED],
    overrides: [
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
        rules: {'no-restricted-imports': ['error', {patterns: [RELATIVE_IMPORTS, DEEP_IMPORTS]}]}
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
