import {defineConfig} from 'vite-plus';

/*
 * Constants.
 */

const REPO_TS_FMT_OPTIONS = {
  arrowParens: 'avoid' as const,
  bracketSpacing: false,
  printWidth: 110,
  trailingComma: 'none' as const,
  tabWidth: 2,
  semi: true,
  singleQuote: true,
  sortImports: true
};

const PANDA_RULE_NAMES = [
  'no-dynamic-styling',
  'no-invalid-token-paths',
  'file-not-included',
  'no-invalid-nesting',
  'extraction-diagnostics',
  'prefer-token',
  'no-primitive-token'
] as const;

/** The React Compiler's rules, which Oxlint implements natively. */
const REACT_COMPILER_RULES = {
  'react/error-boundaries': 'error',
  'react/globals': 'error',
  'react/immutability': 'error',
  'react/incompatible-library': 'error',
  'react/preserve-manual-memoization': 'error',
  'react/purity': 'error',
  'react/refs': 'error',
  'react/set-state-in-effect': 'error',
  'react/set-state-in-render': 'error',
  'react/static-components': 'error',
  'react/unsupported-syntax': 'error',
  'react/use-memo': 'error'
} as const;

const REACT_WORKSPACES = ['packages/ui/**', 'apps/local/**'];

/*
 * Config.
 */

export default defineConfig({
  run: {
    cache: true
  },
  staged: {
    // `comment-fmt` runs last, after `vp check --fix`. oxfmt re-indents comments as part of
    // formatting the code around them. comment-fmt's width math depends on a comment's final
    // indentation, so it has to see the post-format result.
    '*': ['vp check --fix', 'comment-fmt --write']
  },
  fmt: {
    ...REPO_TS_FMT_OPTIONS,
    sortPackageJson: {sortScripts: true},
    ignorePatterns: ['dist/**', '.vite/**', 'node_modules/**', '**/styled-system/**', '**/routeTree.gen.ts']
  },
  lint: {
    // Listing plugins replaces Oxlint's defaults, so `unicorn` and `oxc` are listed alongside ours.
    plugins: ['typescript', 'unicorn', 'oxc', 'import'],
    options: {typeAware: true, typeCheck: true},
    rules: {
      curly: ['error', 'all'],
      'no-nested-ternary': 'error',
      // Gates the explicit `.ts`/`.tsx` import-suffix convention.
      'import/extensions': ['error', 'ignorePackages'],
      'typescript/consistent-type-definitions': ['error', 'type'],
      'typescript/consistent-type-imports': 'error',
      'unicorn/no-array-for-each': 'error',
      // `ui` wraps every React Aria primitive once, with the app's defaults.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {name: 'react-aria-components', message: 'Use the `@typerionlabs/ui` primitive that wraps it.'}
          ]
        }
      ]
    },
    ignorePatterns: ['**/styled-system/**', '**/routeTree.gen.ts'],
    overrides: [
      {
        files: ['packages/ui/**'],
        jsPlugins: [{name: '@pandacss/ui', specifier: './packages/ui/oxlint-panda.ts'}],
        rules: {...computePandaRules('@pandacss/ui'), 'no-restricted-imports': 'off'}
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
        // `ui`'s `Icon` draws every icon, so only the glyphs an app uses ship, each with its name.
        files: ['**/*.tsx'],
        excludeFiles: ['packages/ui/**'],
        plugins: ['react'],
        rules: {
          'react/forbid-elements': [
            'error',
            {forbid: [{element: 'svg', message: 'Draw icons with `Icon` from `@typerionlabs/ui`.'}]}
          ]
        }
      },
      {
        files: REACT_WORKSPACES,
        plugins: ['react'],
        rules: {
          'react/rules-of-hooks': 'error',
          'react/exhaustive-deps': 'error',
          ...REACT_COMPILER_RULES
        }
      }
    ]
  }
});

/*
 * Helpers.
 */

function computePandaRules(plugin: string): Record<string, 'error'> {
  return Object.fromEntries(PANDA_RULE_NAMES.map(ruleName => [`${plugin}/${ruleName}`, 'error']));
}
