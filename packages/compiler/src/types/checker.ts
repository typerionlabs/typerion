import type {Notebook} from '@typerionlabs/format';

import type {SqlCompletionCatalog} from '#/sqlCompletionCatalog.ts';
import type {BuildResult, DependencyResolution} from '#/types/compile.ts';
import type {
  CellCompletions,
  CellHover,
  CellOffset,
  CellSignatureHelp,
  DefinitionTarget,
  ReferencesAnswer,
  RenameOutcome,
  ResolvedCompletion,
  LanguageCompletionItem
} from '#/types/language.ts';
import type {PythonCheckRecovery} from '#/types/python.ts';

/*
 * Types.
 */

/**
 * A check's answer: the build, or why the checker couldn't give one. `crashed` is an error the checker
 * answered with, and `unanswered` is a checker that died, stalled or was stopped before it answered.
 */
export type CheckOutcome =
  | {
      readonly kind: 'checked';
      readonly result: BuildResult;
      /** How long the build took once the checker's tools were loaded, absent for a build made elsewhere. */
      readonly checkMs?: number;
    }
  | {readonly kind: 'crashed'; readonly message: string}
  | {readonly kind: 'unanswered'; readonly message: string};

export type LanguageAnswers = {
  readonly hover: CellHover | undefined;
  readonly complete: CellCompletions | undefined;
  readonly resolveCompletion: ResolvedCompletion;
  readonly signatureHelp: CellSignatureHelp | undefined;
  readonly definition: readonly DefinitionTarget[];
  readonly references: ReferencesAnswer;
  readonly rename: RenameOutcome;
};

export type LanguageFeature = keyof LanguageAnswers;

/** Each question carries the whole notebook, so it reads the latest text. */
export type LanguageQuestion =
  | (CellOffset & {readonly feature: 'hover'})
  | (CellOffset & {readonly feature: 'complete'; readonly triggerCharacter: string | undefined})
  | {
      readonly feature: 'resolveCompletion';
      readonly notebook: Notebook;
      readonly cell: string;
      readonly item: LanguageCompletionItem;
    }
  | (CellOffset & {readonly feature: 'signatureHelp'; readonly triggerCharacter: string | undefined})
  | (CellOffset & {readonly feature: 'definition'})
  | (CellOffset & {readonly feature: 'references'})
  | (CellOffset & {readonly feature: 'rename'; readonly newName: string});

export type LanguageAnswer = {
  readonly [Feature in LanguageFeature]: {
    readonly feature: Feature;
    readonly value: LanguageAnswers[Feature];
  };
}[LanguageFeature];

export type CheckerRequest =
  | {
      readonly kind: 'check';
      readonly id: number;
      readonly notebook: Notebook;
      readonly importPolicy: 'pinned' | 'update';
      readonly pythonRecovery?: PythonCheckRecovery;
    }
  | {
      readonly kind: 'ask';
      readonly id: number;
      readonly question: LanguageQuestion;
      readonly pythonRecovery?: PythonCheckRecovery;
    }
  | {
      readonly kind: 'sqlCatalog';
      readonly id: number;
      readonly notebook: Notebook;
      readonly cell: string;
      readonly pythonRecovery?: PythonCheckRecovery;
    }
  | {readonly kind: 'resolved'; readonly id: number; readonly resolution: DependencyResolution};

/**
 * What the worker sends back. A check or question that failed answers `crashed`.
 */
export type CheckerReply =
  | (CheckOutcome & {readonly id: number; readonly pythonCell?: string})
  | {readonly kind: 'answered'; readonly id: number; readonly answer: LanguageAnswer}
  | {readonly kind: 'sqlCatalog'; readonly id: number; readonly value: SqlCompletionCatalog}
  | {
      readonly kind: 'resolve';
      readonly id: number;
      readonly specifier: string;
      readonly pinnedHash: string | undefined;
    }
  | {readonly kind: 'progress'};

/** The worker as the page sees it, which a test can stand in for. */
export type CheckerWorker = {
  readonly postMessage: (request: CheckerRequest) => void;
  readonly addEventListener: {
    (type: 'message', listener: (event: {readonly data: CheckerReply}) => void): void;
    (type: 'error' | 'messageerror', listener: () => void): void;
  };
  readonly terminate: () => void;
};

export type CheckerPort = {
  readonly postMessage: (reply: CheckerReply) => void;
  readonly addEventListener: (
    type: 'message',
    listener: (event: {readonly data: CheckerRequest}) => void
  ) => void;
};
