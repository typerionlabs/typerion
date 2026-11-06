import type {UserConfig} from 'vite-plus';
import type {OxfmtConfig} from 'vite-plus/fmt';
import type {DummyRuleMap, OxlintConfig} from 'vite-plus/lint';

/*
 * Constants.
 */

/** How every Typerion repo formats its code. Each repo adds its own `ignorePatterns`. */
export const FMT_OPTIONS: OxfmtConfig = {
  arrowParens: 'avoid',
  bracketSpacing: false,
  printWidth: 110,
  trailingComma: 'none',
  tabWidth: 2,
  semi: true,
  singleQuote: true,
  sortImports: true,
  sortPackageJson: {sortScripts: true}
};

export const STAGED: NonNullable<UserConfig['staged']> = {
  // `comment-fmt` runs last, after `vp check --fix`. oxfmt re-indents comments as part of
  // formatting the code around them. comment-fmt's width math depends on a comment's final
  // indentation, so it has to see the post-format result.
  '*': ['vp check --fix', 'comment-fmt --write']
};

/** Listing plugins replaces Oxlint's defaults, so `unicorn` and `oxc` are listed alongside ours. */
export const LINT_PLUGINS: NonNullable<OxlintConfig['plugins']> = ['typescript', 'unicorn', 'oxc', 'import'];

export const LINT_OPTIONS: NonNullable<OxlintConfig['options']> = {typeAware: true, typeCheck: true};

/** Rules for every file. Each repo adds `no-restricted-imports`, since its patterns vary by repo. */
export const BASE_RULES: DummyRuleMap = {
  curly: ['error', 'all'],
  'no-nested-ternary': 'error',
  // Gates the explicit `.ts`/`.tsx` import-suffix convention.
  'import/extensions': ['error', 'ignorePackages'],
  'typescript/consistent-type-definitions': ['error', 'type'],
  'typescript/consistent-type-imports': 'error',
  'unicorn/no-array-for-each': 'error'
};

/** A workspace's own modules import each other as `#/…`, never by relative path. */
export const RELATIVE_IMPORTS = {
  group: ['./*', '../*'],
  message: 'Import a module of this workspace as `#/…`.'
};

/** Another workspace is reached only through what its `exports` lists. */
export const DEEP_IMPORTS = {
  group: ['@typerionlabs/*/src/*', '@typerionlabs/*/dist/*'],
  message: "Import what the package's `exports` lists."
};

/** `ui` wraps every React Aria primitive once, with the app's defaults. */
export const REACT_ARIA_IMPORT = {
  name: 'react-aria-components',
  message: 'Use the `@typerionlabs/ui` primitive that wraps it.'
};

/** `ui`'s `Icon` draws every icon, so only the glyphs an app uses ship, each with its name. */
export const ICON_RULES: DummyRuleMap = {
  'react/forbid-elements': [
    'error',
    {forbid: [{element: 'svg', message: 'Draw icons with `Icon` from `@typerionlabs/ui`.'}]}
  ]
};

/** The rules of hooks, plus the React Compiler's rules, which Oxlint implements natively. */
export const REACT_RULES: DummyRuleMap = {
  'react/rules-of-hooks': 'error',
  'react/exhaustive-deps': 'error',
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

/*
 * Helpers.
 */

/** Turns on every Panda rule under `plugin`, the name a workspace gives its Panda `jsPlugins` entry. */
export function computePandaRules(plugin: string): DummyRuleMap {
  return Object.fromEntries(PANDA_RULE_NAMES.map(ruleName => [`${plugin}/${ruleName}`, 'error']));
}
