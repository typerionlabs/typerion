/*
 * Finds the declarations for a package subpath that esm.sh gives no types for, through the types
 * package's own `package.json`. esm.sh types a package's main entry but not subpaths such as three's
 * `./addons/*`, which `@types/three` maps with `exports` patterns. Nothing here knows any package.
 */

/*
 * Types.
 */

/** The parts of a `package.json` that place declarations. */
export type TypesManifest = {
  readonly exports?: unknown;
  readonly typesVersions?: unknown;
};

/*
 * Constants.
 */

/** The `exports` conditions TypeScript's bundler resolution matches for declarations, in priority order. */
const TYPES_CONDITIONS = ['types', 'import', 'module', 'browser', 'default'] as const;

const DECLARATION_EXTENSIONS: readonly (readonly [string, string])[] = [
  ['.mjs', '.d.mts'],
  ['.cjs', '.d.cts'],
  ['.js', '.d.ts'],
  ['.jsx', '.d.ts'],
  ['.ts', '.d.ts']
];

/*
 * Helpers.
 */

/**
 * The root URL of the package a types URL belongs to: `https://esm.sh/@types/three@~0.186.0/index.d.ts`
 * gives `https://esm.sh/@types/three@~0.186.0/`. Undefined for a URL with no package in its path.
 */
export function computeTypesPackageRoot(typesUrl: string): string | undefined {
  const url = new URL(typesUrl);
  const segments = url.pathname.split('/').filter(segment => segment !== '');
  const nameSegmentCount = segments[0]?.startsWith('@') ? 2 : 1;
  const packageSegments = segments.slice(0, nameSegmentCount);
  if (packageSegments.length < nameSegmentCount || !packageSegments.at(-1)?.includes('@')) {
    return undefined;
  }
  return `${url.origin}/${packageSegments.join('/')}/`;
}

/**
 * The files, relative to the types package's root and in the order to try, that may declare `subpath`.
 * The plain path is the fallback for a package with no `typesVersions` or `exports` match.
 */
export function listSubpathDeclarationCandidates(
  manifest: TypesManifest,
  subpath: string
): readonly string[] {
  const request = `.${subpath}`;
  const mapped = [
    ...resolveTypesVersions(manifest.typesVersions, request.slice(2)).map(path => `./${path}`),
    ...resolveExports(manifest.exports, request)
  ];
  const targets = mapped.length > 0 ? mapped : [request];
  return [...new Set(targets.flatMap(listDeclarationFiles))].map(path =>
    path.startsWith('./') ? path.slice(2) : path
  );
}

function resolveExports(exportsField: unknown, request: string): readonly string[] {
  if (typeof exportsField === 'string' || Array.isArray(exportsField)) {
    return request === '.' ? resolveTarget(exportsField, '') : [];
  }
  if (!isRecord(exportsField)) {
    return [];
  }
  const keys = Object.keys(exportsField);
  // A map of conditions rather than subpaths applies to the main entry only.
  if (!keys.some(key => key.startsWith('.'))) {
    return request === '.' ? resolveTarget(exportsField, '') : [];
  }
  const exact = exportsField[request];
  if (exact !== undefined) {
    return resolveTarget(exact, '');
  }
  // The longest pattern prefix wins, as in Node's resolution.
  const pattern = keys
    .filter(key => key.includes('*'))
    .map(key => {
      const [prefix = '', suffix = ''] = key.split('*');
      return {key, prefix, suffix};
    })
    .filter(
      ({prefix, suffix}) =>
        request.startsWith(prefix) &&
        request.endsWith(suffix) &&
        request.length >= prefix.length + suffix.length
    )
    .toSorted((first, second) => second.prefix.length - first.prefix.length)[0];
  if (pattern === undefined) {
    return [];
  }
  const match = request.slice(pattern.prefix.length, request.length - pattern.suffix.length);
  return resolveTarget(exportsField[pattern.key], match);
}

function resolveTarget(target: unknown, match: string): readonly string[] {
  if (typeof target === 'string') {
    return [target.replaceAll('*', match)];
  }
  if (Array.isArray(target)) {
    return target.flatMap(alternative => resolveTarget(alternative, match));
  }
  if (!isRecord(target)) {
    return [];
  }
  return TYPES_CONDITIONS.flatMap(condition =>
    target[condition] === undefined ? [] : resolveTarget(target[condition], match)
  );
}

/** The paths `typesVersions` maps a request to, using the first entry, whose range nearly always is `*`. */
function resolveTypesVersions(typesVersions: unknown, request: string): readonly string[] {
  if (!isRecord(typesVersions)) {
    return [];
  }
  const mappings = Object.values(typesVersions)[0];
  if (!isRecord(mappings)) {
    return [];
  }
  return Object.entries(mappings).flatMap(([key, targets]) => {
    const [prefix = '', suffix = ''] = key.split('*');
    const isMatch = key.includes('*')
      ? request.startsWith(prefix) && request.endsWith(suffix)
      : request === key;
    if (!isMatch || !Array.isArray(targets)) {
      return [];
    }
    const match = request.slice(prefix.length, request.length - suffix.length);
    return targets.flatMap(target => (typeof target === 'string' ? [target.replaceAll('*', match)] : []));
  });
}

/**
 * The declaration files a mapped path may name: itself, its sibling, or the files it is a folder or stem of.
 */
function listDeclarationFiles(path: string): readonly string[] {
  if (/\.d\.[mc]?ts$/.test(path)) {
    return [path];
  }
  const extension = DECLARATION_EXTENSIONS.find(([source]) => path.endsWith(source));
  if (extension !== undefined) {
    return [`${path.slice(0, -extension[0].length)}${extension[1]}`];
  }
  return [`${path}.d.ts`, `${path}/index.d.ts`];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
