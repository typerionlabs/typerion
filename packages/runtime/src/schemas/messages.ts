/*
 * Notebook code runs on the sandbox origin and can post anything, so each side parses every message it
 * receives before it reads one.
 */

import type {ResultColumnType} from '@typerionlabs/format';
import {CRAN_PACKAGE_NAME_PATTERN, CRAN_PACKAGE_VERSION_PATTERN} from '@typerionlabs/format/cran-packages';
import {luaPackageFilesSchema} from '@typerionlabs/format/schemas/lock';
import {createPythonPackageEnvironmentSchema} from '@typerionlabs/python/schemas';
import * as v from 'valibot';

import {FRAME_SHORTCUTS} from '#/frameShortcuts.ts';
import {createCapturedGraphSchema} from '#/schemas/capturedGraph.ts';
import type {RunDependencies} from '#/schemas/capturedGraph.ts';
import {bindingIdSchema, chartPickPartsSchema} from '#/schemas/chartPicks.ts';
import {codeCellMetadataSchema, readerCellSchema} from '#/schemas/codeCells.ts';
import type {viewShellSchema} from '#/schemas/codeCells.ts';
import {
  controlDescriptorsSchema,
  controlIdSchema,
  controlSnapshotsSchema,
  controlValueSchema
} from '#/schemas/controls.ts';
import {
  chartIdSchema,
  chartLimitsSchema,
  chartRedrawSchema,
  displayFailureSchema,
  displayValueSchema,
  figureValueSchema
} from '#/schemas/displays.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {
  MAX_EXPORTS,
  MAX_LEAKED_GLOBALS,
  exportsSchema,
  exportColumnNamesSchema,
  inspectedLevelSchema,
  inspectedPathSchema,
  legendEntriesSchema,
  logEntriesSchema,
  textSchema
} from '#/schemas/outputValues.ts';
import type {legendEntrySchema, LOG_LEVELS} from '#/schemas/outputValues.ts';
import {packageStoresSchema} from '#/schemas/packageStores.ts';
import {
  MAX_RECORDED_TABLE_LENGTH,
  MAX_TABLE_COLUMNS,
  rowIdsSchema,
  tableMatchSchema,
  tablePageSchema,
  tableQuerySchema
} from '#/schemas/tables.ts';

export {
  LOG_LEVELS,
  MAX_EXPORTS,
  MAX_LEAKED_GLOBALS,
  MAX_LEGEND_ENTRIES,
  MAX_LOG_BATCH_LENGTH,
  MAX_LOG_ENTRIES,
  MAX_LOG_ENTRY_LENGTH
} from '#/schemas/outputValues.ts';
export {FIRST_PAGE_SIZE} from '#/schemas/tables.ts';

/*
 * Constants.
 */

/** Tags Typerion's own messages, so unrelated `postMessage` traffic is ignored. */
export const RUNTIME_CHANNEL = 'typerion-runtime';

export const PARENT_ORIGIN_PARAM = 'parent';

/** Sets the first-frame theme, since no message can arrive before it. */
export const THEME_PARAM = 'theme';

/**
 * Says the runtime frame may ask the host for its runtime files, since a frame that may not must never
 * wait on the question. Absent means every file comes from its CDN.
 */
export const RUNTIME_FILES_PARAM = 'runtime-files';

/** Only the resolved theme is sent. Contrast and forced colors are the device's, so each frame reads them. */
export const FRAME_THEMES = ['light', 'dark'] as const;

/**
 * The most an error holds. This and the caps below are what a message holds, which the runtime keeps
 * to. A message past them is forged, and the host drops it before it reads further.
 */
export const MAX_ERROR_LENGTH = 20_000;

/**
 * Why an uncaught error happened, when a host words it in its own terms. `unreadable-host-message` is a
 * host message the runtime can't read, as when the page and its runtime are from different versions.
 */
const UNCAUGHT_CAUSES = ['unreadable-host-message'] as const;

/** The longest name a host may ask R about, past any name an author writes. */
export const MAX_R_NAME_LENGTH = 200;

/** A name R looks up without calling anything: `x`, `pkg::f`, `cell.y::x`, or a `$` chain, `df$col`. */
export const R_NAME_PATTERN = /^(?:[A-Za-z.][\w.]*:::?)?[A-Za-z.][\w.]*(?:\$[A-Za-z.][\w.]*)*$/;

/** What's typed so far, which may end mid-name, after `$` or after `::`. */
const R_TOKEN_PATTERN = /^(?:[A-Za-z.][\w.]*:::?)?(?:[A-Za-z.][\w.]*\$)*[\w.]*$/;

export const MAX_R_COMPLETIONS = 200;

const MAX_R_PARAMETERS = 100;

export const MAX_R_SUMMARY_LENGTH = 4_000;

/** UTF-16 code units match JavaScript string lengths and bound each transported text update. */
export const MAX_CELL_TEXT_LENGTH = 1_000_000;

/** Bounds placeholder lists before either formatting or schema traversal. */
export const MAX_CELL_TEXT_VALUES = 1000;

/** How often an exported signal's preview follows its value at most, so a drag sends a few a second. */
export const EXPORT_PREVIEW_MS = 100;

/** A SHA-256 as 64 lowercase hex digits. */
const SHA_256_HEX_PATTERN = /^[0-9a-f]{64}$/;

/** Where a lane installs its cells' packages from. */
const PACKAGE_ECOSYSTEMS = ['cran'] as const;

/** More CRAN packages than any notebook uses, with all they need, so a forged list costs little. */
export const MAX_PACKAGES = 2000;

/**
 * Where a TypeScript cell's npm packages load from. The compiler pins each import to an exact version
 * there, and it is the one host the runtime page's policy takes scripts from, beside the sandbox's own
 * files and the cells' blob modules.
 */
export const PACKAGE_ORIGIN = 'https://esm.sh';

/** More package imports than any notebook writes, so a forged map costs little. */
const MAX_PACKAGE_IMPORTS = 1000;

/** Caps one tick, so a tab back from the background moves clocks by a step, not by the time away. */
export const MAX_TICK_MS = 100;

/** More cells than a notebook removes at once, so a forged list is refused before its entries are read. */
export const MAX_DROP_CELLS = 10_000;

/** More tables than a query reads, so a forged check is refused before its tables are read. */
export const MAX_CHECKED_TABLES = 64;

/** A query longer than any an author writes, so a forged check is refused before it's parsed. */
export const MAX_CHECKED_SOURCE_LENGTH = 1_000_000;

/** More packages than one cell names. */
export const MAX_CHECKED_R_PACKAGES = 200;

/*
 * Schemas.
 */

const channelSchema = v.literal(RUNTIME_CHANNEL);

const runIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** Ties an answer to its question. */
const requestIdSchema = runIdSchema;

/** Counts a reader's changes to a table's picks, so the page can tell which an answer is about. */
const revisionSchema = runIdSchema;

const errorSchema = v.pipe(v.string(), v.maxLength(MAX_ERROR_LENGTH));

const frameThemeSchema = v.picklist(FRAME_THEMES);

export const rSharesSchema = v.pipe(
  v.custom<readonly unknown[]>(value => Array.isArray(value) && value.length <= MAX_EXPORTS),
  v.array(
    v.strictObject({
      name: v.pipe(v.string(), v.nonEmpty(), v.maxLength(MAX_TEXT_LENGTH)),
      type: v.pipe(v.string(), v.nonEmpty(), v.maxLength(MAX_TEXT_LENGTH))
    })
  ),
  v.readonly()
);

/**
 * Every type a result column declares, listed here since the runtime's config loads this file in Node,
 * which can't read `format`'s own list. The check below fails to compile when the two differ.
 */
const CHECKED_COLUMN_TYPES = [
  'number',
  'text',
  'boolean',
  'date',
  'datetime',
  'time',
  'bytes',
  'other'
] as const satisfies readonly ResultColumnType[];

/** A column a table declares, which a check's stand-in table has, empty. */
const checkedColumnSchema = v.strictObject({
  name: textSchema,
  type: v.picklist(CHECKED_COLUMN_TYPES),
  hasBlank: v.boolean()
});

/** A name a checked query uses that DuckDB couldn't find, in its words, and that name. */
const sqlCheckProblemSchema = v.strictObject({message: errorSchema, name: textSchema});

/**
 * A check's answer: the query binds, it names something that doesn't exist, or it wasn't checked, as
 * when it isn't a query a check reads or a newer check replaced it.
 */
const sqlCheckAnswerSchema = v.variant('outcome', [
  v.strictObject({outcome: v.literal('binds')}),
  v.strictObject({outcome: v.literal('problem'), problem: sqlCheckProblemSchema}),
  v.strictObject({outcome: v.literal('unchecked')})
]);

const typeScriptCellSchema = v.strictObject({...codeCellMetadataSchema.entries, javascript: v.string()});

/** SQL keeps its compiled import metadata and runs its query in DuckDB's lazy Worker. */
const sqlCellSchema = v.strictObject({...typeScriptCellSchema.entries, language: v.literal('sql')});

const nativeCellFields = {
  name: textSchema,
  restoreControls: v.optional(controlSnapshotsSchema),
  controlRetention: v.optional(v.literal('reader')),
  source: v.string()
};

/** A Python cell runs from its source, in Pyodide. */
const pythonCellSchema = v.strictObject({
  ...nativeCellFields,
  language: v.literal('python'),
  packages: v.optional(createPythonPackageEnvironmentSchema(MAX_PACKAGES, MAX_TEXT_LENGTH))
});

/** An archive's SHA-256, as the notebook's lock writes it. */
const sha256Schema = v.pipe(
  v.string(),
  v.regex(SHA_256_HEX_PATTERN, 'needs its `sha256` as 64 lowercase hex digits.')
);

const luaPackagesSchema = v.pipe(
  v.array(
    v.strictObject({
      name: v.pipe(textSchema, v.minLength(1)),
      version: v.pipe(textSchema, v.minLength(1)),
      sha256: sha256Schema,
      lua: luaPackageFilesSchema
    })
  ),
  v.maxLength(MAX_PACKAGES),
  v.readonly()
);

const luaCellSchema = v.strictObject({
  ...nativeCellFields,
  language: v.literal('lua'),
  packages: v.optional(luaPackagesSchema)
});

const TOO_LONG = `is longer than ${MAX_TEXT_LENGTH.toLocaleString('en-US')} characters. Use the package's name and version as CRAN lists them.`;

const packageNameSchema = v.pipe(
  v.string(),
  v.regex(
    CRAN_PACKAGE_NAME_PATTERN,
    "isn't a package name. Start with a letter, then use letters, digits and dots, such as `data.table`."
  ),
  v.maxLength(MAX_TEXT_LENGTH, TOO_LONG)
);

const packageVersionSchema = v.pipe(
  v.string(),
  v.regex(
    CRAN_PACKAGE_VERSION_PATTERN,
    "isn't a version. Write digits joined by dots or dashes, such as `1.8.0`."
  ),
  v.maxLength(MAX_TEXT_LENGTH, TOO_LONG)
);

/** A package as the notebook's lock pins it: its version, and its archive's SHA-256 once known. */
const packagePinSchema = v.strictObject({version: packageVersionSchema, sha256: v.optional(sha256Schema)});

/** The packages a run installed, each at its version with its archive's SHA-256. */
export const installedPackagesSchema = v.pipe(
  v.record(packageNameSchema, v.strictObject({version: packageVersionSchema, sha256: sha256Schema})),
  v.check(packages => Object.keys(packages).length <= MAX_PACKAGES)
);

/** A package a run installed, as a lane reports it: as the lock pins it, and what it needs to load. */
export const laneInstalledPackagesSchema = v.pipe(
  v.record(
    packageNameSchema,
    v.strictObject({
      version: packageVersionSchema,
      sha256: sha256Schema,
      needs: v.pipe(v.array(packageNameSchema), v.maxLength(MAX_PACKAGES), v.readonly())
    })
  ),
  v.check(packages => Object.keys(packages).length <= MAX_PACKAGES)
);

/** What each package a run installed needs to load, by the package's name. */
export const packageNeedsSchema = v.pipe(
  v.record(packageNameSchema, v.pipe(v.array(packageNameSchema), v.maxLength(MAX_PACKAGES), v.readonly())),
  v.check(packages => Object.keys(packages).length <= MAX_PACKAGES)
);

/** The fixed-version CRAN archives a run may install, with a digest when already known. */
export const cranPinsSchema = v.pipe(
  v.record(packageNameSchema, packagePinSchema),
  v.check(
    pins => Object.keys(pins).length <= MAX_PACKAGES,
    `A run can pin at most ${MAX_PACKAGES.toLocaleString('en-US')} CRAN packages. Remove the ones no R cell loads.`
  )
);

/**
 * An R cell runs from its source, in webR. `packages` is what the notebook's lock pins for CRAN, both
 * the packages cells use and what those need, which the run installs at their pins.
 */
const rCellSchema = v.strictObject({
  ...nativeCellFields,
  language: v.literal('r'),
  packages: v.optional(cranPinsSchema)
});

/** Retains an owner's last run without supplying a body that any admission path could execute. */
const heldCellSchema = v.strictObject({
  ...codeCellMetadataSchema.entries,
  kind: v.literal('held')
});

const runCellSchema = v.union([
  typeScriptCellSchema,
  pythonCellSchema,
  rCellSchema,
  luaCellSchema,
  sqlCellSchema,
  heldCellSchema
]);

export const runCellsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_DROP_CELLS),
  v.array(runCellSchema)
);

/** A module of the package CDN by its full URL, which is all the runtime page's policy lets load. */
const packageModuleUrlSchema = v.pipe(
  v.string(),
  v.maxLength(MAX_TEXT_LENGTH),
  v.check(
    url => URL.parse(url)?.origin === PACKAGE_ORIGIN,
    `A package's module URL is on ${PACKAGE_ORIGIN}, as the compiler resolves it.`
  )
);

/**
 * The module URL of each package specifier the run's cells import, such as `clsx` or
 * `react/jsx-runtime`, as the compiler pinned them.
 */
export const moduleUrlByPackageSchema = v.pipe(
  v.custom<Readonly<Record<string, unknown>>>(
    input => typeof input === 'object' && input !== null && Object.keys(input).length <= MAX_PACKAGE_IMPORTS,
    `A run names at most ${MAX_PACKAGE_IMPORTS} package modules.`
  ),
  v.record(textSchema, packageModuleUrlSchema)
);

export const capturedGraphSchema = createCapturedGraphSchema({
  packageModuleUrlSchema,
  pythonPackagesSchema: createPythonPackageEnvironmentSchema(MAX_PACKAGES, MAX_TEXT_LENGTH),
  luaPackagesSchema,
  cranPinsSchema,
  cellSchema: codeCellMetadataSchema,
  maxCells: MAX_DROP_CELLS,
  maxImports: MAX_PACKAGE_IMPORTS
});

/** The captured graph a stored reader build holds, whose cells restore no controls. */
export const readerImportsSchema = createCapturedGraphSchema({
  packageModuleUrlSchema,
  pythonPackagesSchema: createPythonPackageEnvironmentSchema(MAX_PACKAGES, MAX_TEXT_LENGTH),
  luaPackagesSchema,
  cranPinsSchema,
  cellSchema: readerCellSchema,
  maxCells: MAX_DROP_CELLS,
  maxImports: MAX_PACKAGE_IMPORTS
});

export const cellNamesSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_DROP_CELLS),
  v.array(v.pipe(textSchema, v.minLength(1)))
);

const cellGenerationsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_DROP_CELLS),
  v.array(v.strictObject({name: textSchema, generation: runIdSchema})),
  v.check(
    entries => new Set(entries.map(entry => entry.name)).size === entries.length,
    'Each cell has one incarnation.'
  )
);

export function checkRunNames(
  names: ReadonlySet<string>,
  dependencies: RunDependencies | undefined,
  generations?: readonly {name: string}[]
): boolean {
  const dependencyNames =
    dependencies?.notebooks.flatMap(notebook => notebook.cells.map(cell => cell.module)) ?? [];
  const allNames = new Set([...names, ...dependencyNames]);
  return (
    allNames.size === names.size + dependencyNames.length &&
    allNames.size <= MAX_DROP_CELLS &&
    (dependencies?.modules.every(module => !names.has(module.specifier)) ?? true) &&
    (generations === undefined ||
      (allNames.size === generations.length && generations.every(cell => allNames.has(cell.name))))
  );
}

export function checkRunBindings(
  names: ReadonlySet<string>,
  dependencies: RunDependencies | undefined,
  heldCells: readonly string[] | undefined
): boolean {
  if (!(heldCells?.every(name => names.has(name)) ?? true)) {
    return false;
  }
  if (dependencies === undefined) {
    return true;
  }
  const adjacencyNames = Object.keys(dependencies.importsByCell);
  return adjacencyNames.length === names.size && adjacencyNames.every(name => names.has(name));
}

const rNameSchema = v.pipe(v.string(), v.maxLength(MAX_R_NAME_LENGTH), v.regex(R_NAME_PATTERN));

const rTokenSchema = v.pipe(v.string(), v.maxLength(MAX_R_NAME_LENGTH), v.regex(R_TOKEN_PATTERN));

/** What a host may ask R about a cell. Only names reach R, never code. */
export const rQuestionSchema = v.variant('kind', [
  // `call`, when the cursor is inside one, lets R complete the call's argument names.
  v.strictObject({kind: v.literal('complete'), token: rTokenSchema, call: v.optional(rNameSchema)}),
  v.strictObject({kind: v.literal('signature'), name: rNameSchema}),
  v.strictObject({kind: v.literal('hover'), name: rNameSchema})
]);

const rParameterSchema = v.strictObject({name: textSchema, default: v.optional(textSchema)});

const rParametersSchema = v.pipe(v.array(rParameterSchema), v.maxLength(MAX_R_PARAMETERS), v.readonly());

/** What R says about a name: its completions, a function's parameters, or a value's summary. */
export const rAnswerSchema = v.variant('kind', [
  v.strictObject({
    kind: v.literal('complete'),
    token: rTokenSchema,
    items: v.pipe(v.array(rNameSchema), v.maxLength(MAX_R_COMPLETIONS), v.readonly())
  }),
  v.strictObject({kind: v.literal('signature'), parameters: rParametersSchema}),
  v.strictObject({
    kind: v.literal('hover'),
    summary: v.optional(v.pipe(v.string(), v.maxLength(MAX_R_SUMMARY_LENGTH))),
    parameters: v.optional(rParametersSchema),
    title: v.optional(textSchema)
  })
]);

export const hostMessageSchema = v.variant('type', [
  v.strictObject({channel: channelSchema, type: v.literal('ping')}),
  v.pipe(
    v.strictObject({
      channel: channelSchema,
      type: v.literal('run'),
      runId: runIdSchema,
      cellGenerations: cellGenerationsSchema,
      heldCells: v.optional(cellNamesSchema),
      execute: v.optional(cellNamesSchema),
      dependencies: v.optional(capturedGraphSchema),
      cells: runCellsSchema,
      moduleUrlByPackage: moduleUrlByPackageSchema,
      packageStores: v.optional(packageStoresSchema),
      /**
       * The lock's `[data]` table, which every file a cell of the run reads must be in. It's plain text
       * to SHA-256 here, not the lock's path rule, because it travels from the host to the sandbox and the
       * host checks it with that rule before it sends a run.
       */
      files: v.record(textSchema, sha256Schema)
    }),
    v.check(run => {
      const names = new Set(run.cells.map(cell => cell.name));
      const dependencies = run.dependencies;
      return (
        (dependencies === undefined || names.size === run.cells.length) &&
        checkRunNames(names, dependencies, run.cellGenerations) &&
        checkRunBindings(names, dependencies, run.heldCells) &&
        (run.execute?.every(name => names.has(name)) ?? true)
      );
    }, 'Every run cell, incarnation, held cell and executed cell belongs to the complete manifest.')
  ),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('preload-engine'),
    runId: runIdSchema,
    language: v.picklist(['python', 'lua'])
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('start-cells'),
    runId: runIdSchema,
    cellGenerations: cellGenerationsSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('remount-views'),
    runId: runIdSchema,
    cellGenerations: cellGenerationsSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('set-control'),
    cellName: textSchema,
    controlId: controlIdSchema,
    value: controlValueSchema
  }),
  /** Whether a cell is on screen. A clock moves only while its cell is, and every cell starts so. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('set-visible'),
    cellName: textSchema,
    isVisible: v.boolean()
  }),
  v.strictObject({channel: channelSchema, type: v.literal('set-theme'), theme: frameThemeSchema}),
  /** Asks a cell's table for one page, answered by `table-page`. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('query-table'),
    requestId: requestIdSchema,
    cellName: textSchema,
    query: tableQuerySchema
  }),
  /** Asks for a cell's whole table as a record keeps it, answered by `table-exported`. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('export-table'),
    requestId: requestIdSchema,
    cellName: textSchema
  }),
  /**
   * Asks for one level of a cell's exported value, `path` being child indices down from the export,
   * answered by `value-inspected`.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('inspect-value'),
    requestId: requestIdSchema,
    cellName: textSchema,
    exportName: textSchema,
    path: inspectedPathSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('export-columns'),
    requestId: requestIdSchema,
    cellName: textSchema,
    exportName: textSchema
  }),
  /**
   * Asks DuckDB whether a query binds against empty tables of the columns each declares, without
   * running it, answered by `sql-checked`.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('check-sql'),
    requestId: requestIdSchema,
    source: v.pipe(v.string(), v.maxLength(MAX_CHECKED_SOURCE_LENGTH)),
    tables: v.pipe(
      v.record(
        textSchema,
        v.pipe(v.array(checkedColumnSchema), v.maxLength(MAX_TABLE_COLUMNS), v.readonly())
      ),
      v.check(tables => Object.keys(tables).length <= MAX_CHECKED_TABLES),
      v.readonly()
    )
  }),
  /**
   * Asks whether webR's build of CRAN holds each named R package,
   * without starting R, answered by `r-packages-checked`.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('check-r-packages'),
    requestId: requestIdSchema,
    names: v.pipe(
      v.array(packageNameSchema),
      v.minLength(1),
      v.maxLength(MAX_CHECKED_R_PACKAGES),
      v.readonly()
    )
  }),
  /** Asks R about a cell's last run, answered by `r-answered`. Never starts R. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('ask-r'),
    requestId: requestIdSchema,
    cellName: textSchema,
    question: rQuestionSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('redraw-chart'),
    requestId: requestIdSchema,
    cellName: textSchema,
    generation: runIdSchema,
    chartId: chartIdSchema,
    limits: v.undefinedable(chartLimitsSchema)
  }),
  /** The rows a reader picked from a cell's table, by identity, as their `revision`th change. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('set-table-selection'),
    cellName: textSchema,
    rowIds: rowIdsSchema,
    revision: revisionSchema
  }),
  /**
   * The rows a reader picked from a cell's table as a match, every row a search and filters keep but
   * some, as their `revision`th change. It replaces any picks by identity, and they replace it.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('set-table-match'),
    cellName: textSchema,
    match: tableMatchSchema,
    revision: revisionSchema
  }),
  /** Stops a cell that runs on and on, as a Python or R loop that never ends. */
  v.strictObject({channel: channelSchema, type: v.literal('stop-cell'), cellName: textSchema}),
  v.strictObject({channel: channelSchema, type: v.literal('drop-cells'), names: cellNamesSchema}),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('tick'),
    deltaMs: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(MAX_TICK_MS))
  }),
  /** One of the notebook's files, answering `read-data-file`, with its bytes transferred. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('data-file'),
    requestId: requestIdSchema,
    path: textSchema,
    answer: v.variant('outcome', [
      v.strictObject({outcome: v.literal('file'), sha256: sha256Schema, bytes: v.instance(ArrayBuffer)}),
      v.strictObject({outcome: v.literal('moved')}),
      v.strictObject({outcome: v.literal('refused'), message: errorSchema}),
      v.strictObject({outcome: v.literal('mismatch')}),
      v.strictObject({outcome: v.literal('unlisted')}),
      v.strictObject({outcome: v.literal('too-large')})
    ])
  }),
  /**
   * The answer to `request-runtime-files`: a port to the shared runtime files origin, transferred, or
   * none when the host has none to give, so the runtime reads every file from its CDN.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('runtime-files'),
    port: v.optional(v.custom<MessagePort>(checkIsMessagePort, 'A port must be a MessagePort.'))
  })
]);

/** Checks the count and aggregate text before Valibot visits individual values. */
export const cellTextValuesSchema = v.pipe(
  v.custom<readonly unknown[]>(
    input => Array.isArray(input) && input.length <= MAX_CELL_TEXT_VALUES,
    computeTextCountProblem
  ),
  v.custom<readonly string[]>(input => {
    // A refused prefix must not make the boundary read any remaining entries.
    let totalLength = 0;
    for (const value of input as readonly unknown[]) {
      if (typeof value !== 'string') {
        return false;
      }
      totalLength += value.length;
      if (totalLength > MAX_CELL_TEXT_LENGTH) {
        return false;
      }
    }
    return true;
  }, computeTextLengthProblem),
  v.array(v.string())
);

/** A caption's or readout's words, held to the cap a text cell's values share. */
export const pageTextSchema = v.pipe(v.string(), v.maxLength(MAX_CELL_TEXT_LENGTH));

/** The npm or CRAN package, or Python import module, named by the actual failure. */
export const missingPackageSchema = v.strictObject({
  ecosystem: v.picklist(['npm', 'python', 'cran']),
  name: textSchema
});

/** Structured preparation work, never inferred from an interpreter's console output. */
export const runLoadingSchema = v.variant('phase', [
  v.strictObject({
    phase: v.picklist(['engine-download', 'engine-start']),
    language: v.picklist(['Python', 'R', 'Lua'])
  }),
  v.strictObject({
    phase: v.literal('packages'),
    names: v.pipe(v.array(textSchema), v.minLength(1), v.maxLength(MAX_PACKAGES))
  }),
  v.strictObject({
    phase: v.picklist(['wheel-download', 'wheel-install']),
    name: textSchema,
    completed: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
    total: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(MAX_PACKAGES))
  }),
  v.strictObject({
    phase: v.picklist(['archive-download', 'archive-install']),
    name: textSchema,
    installed: v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(MAX_PACKAGES))
  }),
  v.strictObject({phase: v.literal('executing')})
]);

export type RunLoading = v.InferOutput<typeof runLoadingSchema>;

export const runtimeMessageSchema = v.variant('type', [
  v.strictObject({channel: channelSchema, type: v.literal('ready')}),
  v.strictObject({channel: channelSchema, type: v.literal('pong')}),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-started'),
    runId: runIdSchema,
    name: textSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-loading'),
    runId: runIdSchema,
    name: textSchema,
    loading: runLoadingSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-finished'),
    runId: runIdSchema,
    name: textSchema,
    durationMs: v.number(),
    exports: exportsSchema,
    rShares: v.optional(
      v.strictObject({
        source: v.pipe(v.string(), v.maxLength(MAX_CELL_TEXT_LENGTH)),
        shares: rSharesSchema
      })
    ),
    /** A SQL cell's result columns, as its query found them, which its file records. */
    columns: v.optional(v.pipe(v.array(checkedColumnSchema), v.maxLength(MAX_TABLE_COLUMNS), v.readonly())),
    controls: controlDescriptorsSchema,
    /** The acknowledged recovery checkpoint, including author/export identity and kept clock time. */
    controlState: v.optional(controlSnapshotsSchema),
    /** The figure the cell shows, which the host draws in a display frame. */
    display: v.optional(displayValueSchema)
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-failed'),
    runId: runIdSchema,
    name: textSchema,
    durationMs: v.number(),
    error: errorSchema,
    cause: v.optional(v.literal('package-load')),
    package: v.optional(missingPackageSchema),
    controls: v.optional(controlDescriptorsSchema),
    controlState: v.optional(controlSnapshotsSchema),
    waitingForFile: v.optional(textSchema)
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-skipped'),
    runId: runIdSchema,
    name: textSchema,
    blockedBy: textSchema,
    waitingForFile: v.optional(textSchema)
  }),
  v.strictObject({channel: channelSchema, type: v.literal('run-finished'), runId: runIdSchema}),
  /**
   * The packages a cell's run installed, each at its version with its archive's SHA-256, which the
   * notebook's lock pins, so the next run installs the same bytes.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-packages'),
    name: textSchema,
    ecosystem: v.picklist(PACKAGE_ECOSYSTEMS),
    packages: installedPackagesSchema
  }),
  /**
   * What each package of a cell's `cell-packages` needs. A message of its own, so a page from an
   * earlier build drops only this one and still pins the installs.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-package-needs'),
    name: textSchema,
    needs: packageNeedsSchema
  }),
  /**
   * The global names a TypeScript cell's body made, sent just after it finished. A message of its own,
   * so a host from before it drops it and still reads the cell's result, and a runtime from before it
   * sends none, which reads as no leaks.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-leaked-globals'),
    name: textSchema,
    names: v.pipe(v.array(textSchema), v.minLength(1), v.maxLength(MAX_LEAKED_GLOBALS), v.readonly())
  }),
  /** What a cell's first run downloaded for its packages, and which packages brought it. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-package-cost'),
    name: textSchema,
    ecosystem: v.picklist(PACKAGE_ECOSYSTEMS),
    packages: v.pipe(v.array(packageNameSchema), v.minLength(1), v.maxLength(MAX_PACKAGES)),
    bytes: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
  }),
  /**
   * The previews of a finished cell's exported signals whose values changed since, as after a pick or
   * a control's move, gathered into one message every `EXPORT_PREVIEW_MS`. Each entry replaces the one
   * of its name.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('exports-changed'),
    name: textSchema,
    exports: exportsSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('control-changed'),
    name: textSchema,
    controlId: controlIdSchema,
    value: controlValueSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-log'),
    name: textSchema,
    entries: logEntriesSchema,
    omitted: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-legend'),
    name: textSchema,
    entries: legendEntriesSchema
  }),
  /** The caption a view cell set, shown under its view, sent when its words change. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-caption'),
    name: textSchema,
    text: pageTextSchema
  }),
  /** What a view cell's readout says now, its lines separated by newlines, sent when its words change. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-readout'),
    name: textSchema,
    text: pageTextSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-text'),
    name: textSchema,
    values: cellTextValuesSchema
  }),
  /** A page of a cell's table, or none for a cell that shows no table. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('table-page'),
    requestId: requestIdSchema,
    page: v.optional(tablePageSchema)
  }),
  /** A cell's whole table as recorded JSON text, or none for a cell that shows none or one too big. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('table-exported'),
    requestId: requestIdSchema,
    json: v.optional(v.pipe(v.string(), v.maxLength(MAX_RECORDED_TABLE_LENGTH)))
  }),
  /** One level of an inspected value. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('value-inspected'),
    requestId: requestIdSchema,
    level: inspectedLevelSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('export-columns-read'),
    requestId: requestIdSchema,
    columns: v.optional(exportColumnNamesSchema)
  }),
  /** What DuckDB found of a checked query. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('sql-checked'),
    requestId: requestIdSchema,
    answer: sqlCheckAnswerSchema
  }),
  /** Which checked R packages webR's build of CRAN lacks, or that its index couldn't be read. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('r-packages-checked'),
    requestId: requestIdSchema,
    answer: v.variant('outcome', [
      v.strictObject({
        outcome: v.literal('checked'),
        missing: v.pipe(v.array(packageNameSchema), v.maxLength(MAX_CHECKED_R_PACKAGES), v.readonly())
      }),
      v.strictObject({outcome: v.literal('unchecked')})
    ])
  }),
  /** No `answer` when R hasn't run, can't answer, or a newer question replaced this one. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('r-answered'),
    requestId: requestIdSchema,
    answer: v.optional(rAnswerSchema)
  }),
  /** A match whose manually included IDs lost rows, without enumerating the uncapped matched rows. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('table-match'),
    name: textSchema,
    match: tableMatchSchema,
    droppedCount: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
    revision: revisionSchema
  }),
  /**
   * A table's picks lost rows its table no longer has, as after its cell ran again with new rows.
   * `rowIds` is what stays picked, worked out from the reader's `revision`th change.
   */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('table-selection'),
    name: textSchema,
    rowIds: rowIdsSchema,
    droppedCount: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
    revision: revisionSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('uncaught'),
    error: errorSchema,
    cause: v.optional(v.picklist(UNCAUGHT_CAUSES))
  })
]);

const chartRedrawAnswerEntries = {
  requestId: requestIdSchema,
  chartId: chartIdSchema,
  redraw: v.optional(chartRedrawSchema),
  error: v.optional(errorSchema)
};

/** A retained figure query is answered privately, outside the host's cell event stream. */
export const chartRedrawnMessageSchema = v.pipe(
  v.strictObject({
    channel: channelSchema,
    type: v.literal('chart-redrawn'),
    ...chartRedrawAnswerEntries,
    name: textSchema
  }),
  v.check(answer => checkChartRedrawAnswer(answer), 'A chart answer holds its figure or its failure.')
);

/**
 * Asks the host for one of the notebook's files, by its path in the lock of run `runId`. The host takes
 * the file's SHA-256 from that lock, never from the sandbox.
 */
const readDataFileMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('read-data-file'),
  requestId: requestIdSchema,
  runId: runIdSchema,
  /** Plain text, not the lock's path rule: the host only looks it up in the lock it already checked. */
  path: textSchema
});

/** Asks the host for a port to the shared runtime files origin, once, as Python or R first starts. */
const requestRuntimeFilesMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('request-runtime-files')
});

/** A runtime file that came from its CDN because the shared origin failed to give it, and why. */
const runtimeFileFallbackMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('runtime-file-fallback'),
  key: textSchema,
  reason: errorSchema
});

/** A completion carries scheduler ownership privately, never as a recorded semantic event. */
const runCompletionSchema = v.strictObject({
  currentRunId: v.optional(runIdSchema),
  queued: v.pipe(
    v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_DROP_CELLS),
    v.array(v.strictObject({runId: runIdSchema, names: cellNamesSchema})),
    v.check(
      entries =>
        new Set(entries.map(entry => entry.runId)).size === entries.length &&
        entries.every(entry => new Set(entry.names).size === entry.names.length),
      'Each queued scope names its bounded admitted cells once.'
    )
  )
});

/** The transport keeps retired async messages separate from the public semantic event. */
export const runtimeEnvelopeSchema = v.pipe(
  v.strictObject({
    channel: channelSchema,
    event: v.union([
      runtimeMessageSchema,
      chartRedrawnMessageSchema,
      readDataFileMessageSchema,
      requestRuntimeFilesMessageSchema,
      runtimeFileFallbackMessageSchema
    ]),
    generation: v.optional(runIdSchema),
    completion: v.optional(runCompletionSchema)
  }),
  v.check(envelope => {
    const isAsyncCellEvent = 'name' in envelope.event && !('runId' in envelope.event);
    return isAsyncCellEvent === (envelope.generation !== undefined);
  }, 'An asynchronous cell event names its originating incarnation.'),
  v.check(envelope => {
    return (envelope.event.type === 'run-finished') === (envelope.completion !== undefined);
  }, 'Only a completed run carries its scheduler snapshot.')
);

/** Sent by a frame's page straight to the app. Cell code can forge it, so the host bounds the height. */
export const viewSizeMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('view-size'),
  /** The viewport that produced the height, so a later layout cannot accept its stale measurement. */
  width: v.pipe(v.number(), v.finite(), v.minValue(0)),
  height: v.pipe(v.number(), v.finite()),
  /**
   * True while a display frame is still drawing, such as while its chart library loads, so its height
   * is not yet the figure's. A view frame never sends it.
   */
  isPending: v.optional(v.boolean()),
  /** A drawn figure's name, read inside the sandbox and exposed as text by the host. */
  accessibleName: v.optional(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)))
});

/** A focused frame may request only these three nonprivileged app commands. */
export const frameShortcutMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('frame-shortcut'),
  shortcut: v.picklist(FRAME_SHORTCUTS)
});

/** A frame requests new limits or restores the retained chart's original limits. */
export const chartLimitsMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('chart-limits'),
  requestId: requestIdSchema,
  chartId: chartIdSchema,
  limits: v.undefinedable(chartLimitsSchema)
});

const showChartRedrawMessageSchema = v.pipe(
  v.strictObject({
    channel: channelSchema,
    type: v.literal('show-chart-redraw'),
    ...chartRedrawAnswerEntries
  }),
  v.check(answer => checkChartRedrawAnswer(answer), 'A chart answer holds its figure or its failure.')
);

/**
 * What the host posts into a display frame: the figure to draw, in the page's theme. A frame on the
 * sandbox origin can be reached by cell code too, so the frame parses this before it draws.
 */
export const displayFrameMessageSchema = v.variant('type', [
  v.strictObject({
    channel: channelSchema,
    type: v.literal('show-display'),
    display: figureValueSchema,
    theme: frameThemeSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('show-pick'),
    bindingId: bindingIdSchema,
    pick: chartPickPartsSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('show-legend-pick'),
    controlId: controlIdSchema,
    pick: chartPickPartsSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('reset-zoom')
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('leave-display')
  }),
  showChartRedrawMessageSchema
]);

export const chartPickMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('chart-pick'),
  bindingId: bindingIdSchema,
  revision: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  pick: chartPickPartsSchema
});

export const recordedLegendPickMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('recorded-legend-pick'),
  controlId: controlIdSchema,
  revision: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  pick: chartPickPartsSchema
});

/** A display frame reports only whether its current chart has moved from its drawn zoom. */
export const chartZoomMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('chart-zoom'),
  isZoomed: v.boolean()
});

/** Sent by a display frame straight to the app when its figure drew nothing. */
export const displayFailedMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('display-failed'),
  failure: displayFailureSchema
});

/*
 * Inferred types.
 */

export type RunCell = v.InferOutput<typeof runCellSchema>;

export type PackagePin = v.InferOutput<typeof packagePinSchema>;
export type PackageEcosystem = (typeof PACKAGE_ECOSYSTEMS)[number];

/** A cell that runs from its source in a Worker of its own language. */
export type LaneCell =
  | v.InferOutput<typeof pythonCellSchema>
  | v.InferOutput<typeof rCellSchema>
  | v.InferOutput<typeof luaCellSchema>;

export type HostMessage = v.InferOutput<typeof hostMessageSchema>;

export type RQuestion = v.InferOutput<typeof rQuestionSchema>;

export type RAnswer = v.InferOutput<typeof rAnswerSchema>;

export type ReadDataFileMessage = v.InferOutput<typeof readDataFileMessageSchema>;

export type SqlCheckProblem = v.InferOutput<typeof sqlCheckProblemSchema>;

export type SqlCheckAnswer = v.InferOutput<typeof sqlCheckAnswerSchema>;

/** Fails to compile when `format` declares a result column type the check's list leaves out. */
type CheckedColumnTypesAreComplete =
  Exclude<ResultColumnType, (typeof CHECKED_COLUMN_TYPES)[number]> extends never ? true : never;
const CHECKED_COLUMN_TYPES_ARE_COMPLETE: CheckedColumnTypesAreComplete = true;
void CHECKED_COLUMN_TYPES_ARE_COMPLETE;

export type FrameTheme = v.InferOutput<typeof frameThemeSchema>;

export type ViewShell = v.InferOutput<typeof viewShellSchema>;

export type LegendEntry = v.InferOutput<typeof legendEntrySchema>;

export type LogLevel = (typeof LOG_LEVELS)[number];

export type DisplayFrameMessage = v.InferOutput<typeof displayFrameMessageSchema>;

export type MissingPackage = v.InferOutput<typeof missingPackageSchema>;

/**
 * Every cell of a run gets a `cell-started`, then a `cell-finished` or `cell-failed`, or a `cell-skipped`
 * alone when a cell it imports didn't finish. `uncaught` is an error thrown outside a run, as by an
 * effect or a timer. A cell's log arrives in batches, each before the message that follows it. A view
 * cell's legend, readout and caption each arrive whenever they change, for the host to show as page
 * text under the frame. The host keeps the last run's until a run ends, then shows that run's own,
 * so a run that sets none ends with none.
 */
export type RuntimeMessage = v.InferOutput<typeof runtimeMessageSchema>;

/*
 * Helpers.
 */

/**
 * Read when a message is checked rather than as this module loads, since a server that imports it may
 * have no `MessagePort` of its own.
 */
function checkIsMessagePort(value: unknown): boolean {
  const PortClass: typeof MessagePort | undefined = globalThis.MessagePort;
  return PortClass !== undefined && value instanceof PortClass;
}

/** Invalid optional diagnostics must not discard a native cell's error or file declarations. */
export function readMissingPackage(input: unknown): MissingPackage | undefined {
  if (input === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(missingPackageSchema, input);
  return parsed.success ? parsed.output : undefined;
}

/** Fixed English grouping matches the author-facing copy, not the displayed values' locale. */
export function computeTextCountProblem(): string {
  return `Text output is limited to ${MAX_CELL_TEXT_VALUES.toLocaleString('en-US')} values per update.`;
}

export function computeTextLengthProblem(): string {
  return `Text output is limited to ${MAX_CELL_TEXT_LENGTH.toLocaleString('en-US')} characters per update.`;
}

function checkChartRedrawAnswer(answer: {
  readonly chartId: v.InferOutput<typeof chartIdSchema>;
  readonly redraw?: v.InferOutput<typeof chartRedrawSchema> | undefined;
  readonly error?: v.InferOutput<typeof errorSchema> | undefined;
}): boolean {
  return (
    !(answer.redraw !== undefined && answer.error !== undefined) &&
    (answer.redraw === undefined || answer.redraw.chartId === answer.chartId)
  );
}
