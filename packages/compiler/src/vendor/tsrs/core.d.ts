/** Request flag: reply with the diagnostics as JSON (`DiagnosticResponse[]`) instead of printing them. */
export declare const REQUEST_JSON_DIAGNOSTICS: 1;
/** Request flag: the host file system is case-insensitive. */
export declare const REQUEST_CASE_INSENSITIVE: 2;
/** Request flag: stdout is a terminal (the default for `--pretty`). */
export declare const REQUEST_TTY: 4;
/** Exit status of a crashed run (a panic, or a trap such as a stack overflow or running out of memory); tsc's own are 0-4. */
export declare const EXIT_CRASHED: 5;

/** A compiled `WebAssembly.Module`, typed structurally so that these declarations need neither lib dom nor @types/node. */
export type WasmModule = object;

/** The module's `WasmMemory`. */
export interface WasmMemory {
    readonly buffer: ArrayBuffer;
}

export declare class WasiExit extends Error {
    code: number;
    constructor(code: number);
}

/** Thrown by a HostFileSystem method for a missing path. */
export declare class NotFoundError extends Error {}

export interface FileStat {
    kind: "f" | "d" | "o";
    size: number | bigint;
    mtimeNs: bigint;
}

/** The file system the module reads and writes through. Paths are absolute, with `/` separators. */
export interface HostFileSystem {
    readFile(path: string): Uint8Array;
    stat(path: string): FileStat;
    /** [kind, name] pairs; kind "l" is a symbolic link (followed by a later stat). */
    readDir(path: string): Array<["f" | "d" | "l" | "o", string]>;
    realpath(path: string): string;
    writeFile(path: string, data: Uint8Array, append: boolean): void;
    remove(path: string): void;
    chtimes(path: string, atimeNs: bigint, mtimeNs: bigint): void;
}

export interface Request {
    cwd: string;
    args: string[];
    flags: number;
}

export interface RunIO {
    env?: Record<string, string | undefined>;
    stdout?(chunk: Uint8Array): void;
    stderr?(chunk: Uint8Array): void;
    beforeRun?(memory: WasmMemory): void;
    afterRun?(memory: WasmMemory): void;
}

export interface RunResult {
    exitCode: number;
    reply: Uint8Array;
    /** Linear memory at the end of the run (it never shrinks, so this is the peak). */
    memoryBytes: number;
}

/** Runs one tsc invocation in a fresh instance of `module`. A trap gives exitCode `EXIT_CRASHED` and a message on stderr. */
export declare function runTsc(module: WasmModule, request: Request, host: HostFileSystem, io?: RunIO): RunResult;

/** `runTsc` with an asynchronous instantiation (browsers forbid a synchronous one of a large module on the page). */
export declare function runTscAsync(module: WasmModule, request: Request, host: HostFileSystem, io?: RunIO): Promise<RunResult>;

export declare function makeRequest(args: string[], options: { cwd: string; json?: boolean; caseInsensitive?: boolean; tty?: boolean }): Request;

export interface MemoryFileSystem extends HostFileSystem {
    /** Files the compiler wrote: path -> text (UTF-8, BOM kept). */
    written: Map<string, string>;
}

/** An in-memory file system over absolute path -> contents; directories are implied by the paths below them. */
export declare function memoryFileSystem(files?: Record<string, string | Uint8Array>, options?: { caseInsensitive?: boolean }): MemoryFileSystem;

export interface DiagnosticPosition {
    line: number;
    character: number;
}

/** The TypeScript API's diagnostic shape; positions are UTF-16 offsets. */
export interface Diagnostic {
    fileName?: string;
    pos: number;
    end: number;
    startPosition?: DiagnosticPosition;
    endPosition?: DiagnosticPosition;
    sourceLines?: Array<{ line: number; text: string }>;
    code: number;
    /** 0 warning, 1 error, 2 suggestion, 3 message */
    category: 0 | 1 | 2 | 3;
    source?: string;
    text: string;
    reportsUnnecessary?: boolean;
    reportsDeprecated?: boolean;
    messageChain?: Diagnostic[];
    relatedInformation?: Diagnostic[];
}

export declare function parseReply(reply: Uint8Array): Diagnostic[];

/** An LSP position: a zero-based line and UTF-16 character. */
export interface Position {
    line: number;
    character: number;
}

/** An LSP range. */
export interface Range {
    start: Position;
    end: Position;
}

/** An LSP `TextEdit`. */
export interface TextEdit {
    range: Range;
    newText: string;
}

/** An LSP `MarkupContent`. The session asks for Markdown. */
export interface MarkupContent {
    kind: "markdown" | "plaintext";
    value: string;
}

/** An LSP `Hover`, as the session returns it. */
export interface Hover {
    contents: MarkupContent;
    range?: Range;
}

/** An LSP `CompletionItem`. `data` is the language service's own: pass the item back unchanged to `resolve`. */
export interface CompletionItem {
    label: string;
    labelDetails?: { detail?: string; description?: string };
    /** An LSP `CompletionItemKind`, for example 2 for a method. */
    kind?: number;
    detail?: string;
    documentation?: MarkupContent | string;
    sortText?: string;
    filterText?: string;
    insertText?: string;
    /** 1 plain text, 2 a snippet. */
    insertTextFormat?: 1 | 2;
    textEdit?: TextEdit | { newText: string; insert: Range; replace: Range };
    /** Edits elsewhere in the file, such as the import line of an auto-import. */
    additionalTextEdits?: TextEdit[];
    commitCharacters?: string[];
    data?: unknown;
}

/** An LSP `CompletionList`. */
export interface CompletionList {
    isIncomplete: boolean;
    items: CompletionItem[];
}

/** An LSP `ParameterInformation`. The label is the parameter's text, or its offsets in the signature label. */
export interface ParameterInformation {
    label: string | [number, number];
    documentation?: MarkupContent | string;
}

/** An LSP `SignatureInformation`. */
export interface SignatureInformation {
    label: string;
    documentation?: MarkupContent | string;
    parameters?: ParameterInformation[];
    activeParameter?: number;
}

/** An LSP `SignatureHelp`. */
export interface SignatureHelp {
    signatures: SignatureInformation[];
    activeSignature?: number;
    activeParameter?: number;
    /** The native callee or contextual token in this document's UTF-16 coordinates. */
    callOwner?: Range;
}

/** An LSP `Location`. The uri is a `file://` URL of a path in the host file system. */
export interface Location {
    uri: string;
    range: Range;
}

/** An LSP `CodeAction` the session offers as a quick fix. `edit.changes` maps a `file://` URL to its edits. */
export interface CodeAction {
    title: string;
    kind?: string;
    isPreferred?: boolean;
    edit?: { changes?: Record<string, TextEdit[]> };
}

export interface SessionOptions {
    /** The file system for files that are not open. */
    fs: HostFileSystem;
    /** Absolute, with `/` separators. Default `/`. */
    cwd?: string;
    caseInsensitive?: boolean;
}

/**
 * A language service session that keeps its program between requests. Paths are absolute. A crash ends the session:
 * that call throws, and so does every later one.
 */
export interface Session {
    open(path: string, version: number, text: string): void;
    /** Replaces the whole text of an open file. */
    change(path: string, version: number, text: string): void;
    close(path: string): void;
    hover(path: string, position: Position): Hover | null;
    completion(path: string, position: Position, triggerCharacter?: string): CompletionList | null;
    /** Adds an item's details: its documentation and, for an auto-import, the import edit. */
    resolve(item: CompletionItem): CompletionItem;
    /** The signatures of the call around `position`, with the active parameter. */
    signatureHelp(path: string, position: Position, triggerCharacter?: string): SignatureHelp | null;
    /** Where the symbol at `position` is defined. Empty when it isn't a symbol or has no source. */
    definition(path: string, position: Position): Location[];
    /** Every place the program uses the symbol at `position`, its declarations included. Empty when it isn't a symbol. */
    references(path: string, position: Position): Location[];
    /**
     * The quick fixes for the diagnostic with `code` at `range`, such as the imports that would declare a missing name.
     * Empty when it has none.
     */
    fixes(path: string, range: Range, code: number): CodeAction[];
    /**
     * Type-checks the open files at `paths` on the session's program and emits their JavaScript, as a `tsc` run would,
     * without building a program from scratch. `files` maps each emitted path to its text. Diagnostics that belong to
     * no file, such as a broken configuration, come first.
     */
    check(paths: string[]): { diagnostics: Diagnostic[]; files: Record<string, string> };
    /**
     * Each open file's declarations, as `tsc --declaration` would write them, by the `.d.ts` path, whether or not the
     * options ask for them. No diagnostics: a declaration that cannot be written is left out.
     */
    declarations(paths: string[]): Record<string, string>;
    /**
     * The edits that rename the symbol at `position` to `newName` everywhere the program uses it, or `null` when there
     * is no symbol there. Throws when the symbol can't be renamed, such as a library's.
     */
    rename(path: string, position: Position, newName: string): { changes?: Record<string, TextEdit[]> } | null;
    dispose(): void;
}

/**
 * Starts a language service session in a new instance of `module`, on the calling thread. The session caches the
 * files that are not open: when they change, start a new session.
 */
export declare function createSession(module: WasmModule, options: SessionOptions): Session;
