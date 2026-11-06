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
    ignorePatterns: ['dist/**', '.vite/**', 'node_modules/**']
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
      'unicorn/no-array-for-each': 'error'
    }
  }
});
