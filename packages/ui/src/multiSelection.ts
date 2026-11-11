import type {PillOption} from '#/ChoicePills.tsx';

/*
 * Types.
 */

/**
 * What a multi-select holds. `all` is every option, including any the options gain later, which a list
 * of every value today is not.
 */
export type MultiSelection = 'all' | readonly string[];

export type MultiSelectOption = Pick<PillOption, 'value' | 'label' | 'swatch'>;

/** Each option's place among the options, by its value. */
export type OptionIndex = ReadonlyMap<string, number>;

/** The options a search matches. `every` stands for all of them, with no search. */
export type ShownOptions = {
  readonly list: readonly MultiSelectOption[];
  readonly values: ReadonlySet<string> | 'every';
};

/*
 * Helpers.
 */

/** Throws unless every option's value is its own, since a value is the option's identity. */
export function computeOptionIndex(label: string, options: readonly MultiSelectOption[]): OptionIndex {
  const index = new Map(options.map((option, place) => [option.value, place] as const));
  if (index.size === options.length) {
    return index;
  }
  const repeated = new Set(
    options.filter((option, place) => index.get(option.value) !== place).map(option => option.value)
  );
  throw new Error(`"${label}" has the option value "${[...repeated].join('", "')}" more than once.`);
}

/**
 * The selection less any value none of the options has, as when the options changed before the
 * selection caught up. Whoever holds the selection reconciles it.
 */
export function dropUnknown(selection: MultiSelection, index: OptionIndex): MultiSelection {
  if (selection === 'all' || selection.every(value => index.has(value))) {
    return selection;
  }
  return selection.filter(value => index.has(value));
}

/** The options whose labels `contains` the query. */
export function computeShown(
  options: readonly MultiSelectOption[],
  query: string,
  contains: (label: string, query: string) => boolean
): ShownOptions {
  if (query === '') {
    return {list: options, values: 'every'};
  }
  const list = options.filter(option => contains(option.label, query));
  return {list, values: new Set(list.map(option => option.value))};
}

/** Every shown option picked, the rest as they were. With no search, that's `all`. */
export function pickShown(
  selection: MultiSelection,
  index: OptionIndex,
  shown: ShownOptions
): MultiSelection {
  if (shown.values === 'every' || selection === 'all') {
    return 'all';
  }
  return sortByPlace(new Set([...selection, ...shown.list.map(option => option.value)]), index);
}

/** Every shown option unpicked, the rest as they were. */
export function clearShown(
  selection: MultiSelection,
  options: readonly MultiSelectOption[],
  shown: ShownOptions
): readonly string[] {
  if (shown.values === 'every') {
    return [];
  }
  const shownValues = shown.values;
  if (selection === 'all') {
    return options.map(option => option.value).filter(value => !shownValues.has(value));
  }
  return selection.filter(value => !shownValues.has(value));
}

/**
 * The shown options picked as `shownPicks` says, the rest as they were, in the options' order. Always a
 * list, since a pick made one at a time is of today's options. Work grows with the selection, not the
 * options, except out of `all`.
 */
export function replaceShown(
  selection: MultiSelection,
  options: readonly MultiSelectOption[],
  index: OptionIndex,
  shown: ShownOptions,
  shownPicks: ReadonlySet<string>
): readonly string[] {
  if (selection === 'all') {
    return options
      .map(option => option.value)
      .filter(value => !checkShown(shown, value) || shownPicks.has(value));
  }
  const hidden = selection.filter(value => !checkShown(shown, value));
  const picked = [...shownPicks].filter(value => checkShown(shown, value));
  return sortByPlace(new Set([...hidden, ...picked]), index);
}

/** Whether some shown option is picked, so clearing them would change the selection. */
export function checkCanClear(selection: MultiSelection, shown: ShownOptions): boolean {
  if (selection === 'all') {
    return shown.list.length > 0;
  }
  return selection.some(value => checkShown(shown, value));
}

/** Whether picking every shown option would change the selection. */
export function checkCanPick(selection: MultiSelection, shown: ShownOptions): boolean {
  if (selection === 'all') {
    return false;
  }
  if (shown.values === 'every') {
    return true;
  }
  const picked = new Set(selection);
  return shown.list.some(option => !picked.has(option.value));
}

/** A selection's words in a line, such as "All", "None", an option's label, or "3 selected". */
export function computeSummary(
  selection: MultiSelection,
  options: readonly MultiSelectOption[],
  index: OptionIndex
): string {
  if (selection === 'all') {
    return 'All';
  }
  const [only, ...others] = selection;
  if (only === undefined) {
    return 'None';
  }
  if (others.length > 0) {
    return `${selection.length} selected`;
  }
  const picked = options[index.get(only) ?? -1];
  if (picked === undefined) {
    throw new Error(`"${only}" is none of the options.`);
  }
  return picked.label;
}

function checkShown(shown: ShownOptions, value: string): boolean {
  return shown.values === 'every' || shown.values.has(value);
}

function sortByPlace(values: ReadonlySet<string>, index: OptionIndex): readonly string[] {
  return [...values].toSorted((first, second) => (index.get(first) ?? 0) - (index.get(second) ?? 0));
}
