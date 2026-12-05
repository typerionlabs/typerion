import type {CellLanguage, LANGUAGES} from '#/languages.ts';

export type {CellLanguage} from '#/languages.ts';

/*
 * Types.
 */

export type CellKind = (typeof LANGUAGES)[CellLanguage]['kind'];

export type LanguageOfKind<Kind extends CellKind> = {
  readonly [Language in CellLanguage]: (typeof LANGUAGES)[Language]['kind'] extends Kind ? Language : never;
}[CellLanguage];

export type CellIdentity = {readonly language?: string};

export type RuntimeCellLanguages = {
  readonly [
    Language in LanguageOfKind<'compiled' | 'query' | 'worker'> as (typeof LANGUAGES)[Language]['runtimeName']
  ]: Language;
};

export type Notebook = {
  /** The title, `''` for none. */
  readonly title: string;
  readonly summary: string;
  /** The cell whose figure previews the notebook, or `undefined` for its first figure. */
  readonly preview: string | undefined;
  /** The front matter keys this version doesn't read, kept so writing the file loses none of them. */
  readonly frontMatter: Readonly<Record<string, unknown>>;
  readonly cells: readonly Cell[];
  /** The notebook's sources, as BibTeX, `''` for none. */
  readonly references: string;
  readonly lock: Lock;
};

export type PublishedAttachment = {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
};

export type PublishedNotebookSnapshot = {
  /** The exact raw notebook-file string. */
  readonly source: string;
  readonly sha256: string;
  readonly manifest: readonly PublishedAttachment[];
};

export type Cell = {
  readonly md: TextCell;
  readonly data: DataCell;
  readonly ts: ScriptCell & {readonly language: 'ts'};
  readonly py: ScriptCell & {readonly language: 'py'};
  readonly lua: ScriptCell & {readonly language: 'lua'};
  readonly r: RCell;
  readonly sql: SqlCell;
}[CellLanguage];

/** What read mode shows of a cell. */
export type ReadPart = 'code' | 'output';

/** An attribute in a fence's or marker's braces, as `width=wide`. */
export type Attribute = readonly [key: string, value: string];

/** A cell's view, as the HTML and CSS of its companion fences. */
export type ViewShell = {readonly html: string; readonly css: string};

export type TextCell = CellFields & {readonly language: 'md'};

export type ScriptCell = CellFields & {readonly language: 'ts' | 'py' | 'lua'};

export type DataColumnType = 'number' | 'text' | 'boolean' | 'date';

export type DataCell = CellFields & {
  readonly language: 'data';
  readonly key: string | undefined;
  readonly set: readonly string[];
  readonly types: readonly {readonly name: string; readonly type: DataColumnType}[];
};

export type ResultColumnType = DataColumnType | 'datetime' | 'time' | 'bytes' | 'other';

export type ResultColumn = {
  readonly name: string;
  readonly type: ResultColumnType;
  readonly hasBlank: boolean;
};

export type SqlCell = CellFields & {
  readonly language: 'sql';
  /** The result's columns from the cell's last run, or `undefined` before it has run. */
  readonly columns: readonly ResultColumn[] | undefined;
};

/** A name an R cell shares, with its value's TypeScript type, or `R` for one only R cells read. */
export type SharedName = {readonly name: string; readonly type: string};

export type RCell = CellFields & {
  readonly language: 'r';
  /** The names the cell shared on its last run, or `undefined` before it has run. */
  readonly shares: readonly SharedName[] | undefined;
};

export type LockEcosystem = 'npm' | 'pypi' | 'cran' | 'luarocks';

export type LockEntry = {
  readonly version: string;
  readonly sha256: string | undefined;
  /** Present only for direct roots in a resolved native package closure. */
  readonly isRoot?: true;
  /** Digest of the resolved native package closure, present only on a direct root. */
  readonly closureSha256?: string;
  /** Lua module providers and installed file hashes from the pinned source rock. */
  readonly lua?: {
    readonly modules: Readonly<Record<string, string>>;
    readonly files: Readonly<Record<string, string>>;
  };
};

/** Entries by ecosystem, then package name. An ecosystem with no entries is left out. */
export type LockTables = Readonly<Partial<Record<LockEcosystem, Readonly<Record<string, LockEntry>>>>>;

export type Lock = {
  readonly packages: LockTables;
  readonly resolved: LockTables;
  /** Published notebook pins, omitted when there are none. */
  readonly imports?: Readonly<Record<string, string>>;
  /** The notebook's files, path to SHA-256, omitted when it has none. */
  readonly data?: Readonly<Record<string, string>>;
  /** The lock's other top-level tables and values, kept as written. */
  readonly kept: Readonly<Record<string, unknown>>;
};

export type CellFields = {
  readonly name: string;
  readonly source: string;
  /** The `read` parts, or `undefined` for read mode's default. */
  readonly read: readonly ReadPart[] | undefined;
  /** The classes in the cell's braces, kept as written. */
  readonly classes: readonly string[];
  /** The attributes this version doesn't read, kept in their order. */
  readonly attributes: readonly Attribute[];
  readonly shell: ViewShell | undefined;
};
