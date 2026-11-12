import {useDeferredValue, useState} from 'react';
import type {CSSProperties} from 'react';
import {Autocomplete, ListBox, ListBoxItem, ListLayout, useFilter, Virtualizer} from 'react-aria-components';
import type {Selection} from 'react-aria-components';

import {Button} from '#/Button.tsx';
import {ChoicePills} from '#/ChoicePills.tsx';
import {checkGlyph, chevronDownGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {
  checkCanClear,
  checkCanPick,
  clearShown,
  computeOptionIndex,
  computeShown,
  computeSummary,
  dropUnknown,
  pickShown,
  replaceShown
} from '#/multiSelection.ts';
import type {MultiSelection, MultiSelectOption, OptionIndex, ShownOptions} from '#/multiSelection.ts';
import {Popover, PopoverTrigger} from '#/Popover.tsx';
import {SearchField} from '#/SearchField.tsx';
import {SWATCH_COLOR_VAR} from '#/theme/controlVars.ts';
import type {ControlInteraction} from '#/types/controls.ts';
import {useAvailabilityFence} from '#/useAvailabilityFence.ts';
import {checkbox, choicePills, multiSelect} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type MultiSelectProps = {
  label: string;
  /** Each `value` is the option's identity, unique among them. Labels may repeat. */
  options: readonly MultiSelectOption[];
  /** A value none of the options has shows as unpicked. Whoever holds the selection reconciles it. */
  selected: MultiSelection;
  /**
   * The most options drawn as pills. Past it, a list behind a button holds them. A count, not the room
   * they'd take, so the control keeps one form at every width and in the server's markup.
   */
  maxPills?: number;
} & ControlInteraction<(selected: MultiSelection) => void>;

type ListProps = {
  label: string;
  options: readonly MultiSelectOption[];
  index: OptionIndex;
  selected: MultiSelection;
  onChange: (selected: MultiSelection) => void;
};

/*
 * Constants.
 */

/** About as many pills as a phone shows in a few lines. */
const DEFAULT_MAX_PILLS = 10;

/** A row's height before it's measured, about a fine pointer's row, so the scrollbar starts close. */
const ROW_ESTIMATE_PX = 32;

/** A touch screen, where focusing the search would raise a keyboard over the list. */
const COARSE_POINTER_QUERY = '(pointer: coarse)';

/*
 * Components.
 */

/**
 * Any number of options, picked as `all` or as a list. A few show as `ChoicePills`. More show behind a
 * button, as a searchable list that draws only the rows in view, so it stays quick at any count.
 *
 * A browser test that opens the list needs `process.env.VIRT_ON` defined, as this package's Vitest
 * config does. Under a test `NODE_ENV` without it, React Aria’s virtualizer draws every row.
 */
export function MultiSelect({
  label,
  options,
  selected,
  onChange,
  isDisabled = false,
  maxPills = DEFAULT_MAX_PILLS
}: MultiSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  // Disabling closes the list, and enabling leaves it shut.
  if (isDisabled && isOpen) {
    setIsOpen(false);
  }
  // A press that lands as the list closes, such as on a row a search still being deferred drew, changes
  // nothing once the control is disabled.
  const fenceRef = useAvailabilityFence(isDisabled ? 'disabled' : 'enabled');
  const change = (next: MultiSelection): void => {
    if (fenceRef.current.availability === 'enabled') {
      onChange?.(next);
    }
  };
  if (!Number.isInteger(maxPills) || maxPills < 0) {
    throw new Error(`"${label}" needs a whole number of pills, such as 10, not ${maxPills}.`);
  }
  const index = computeOptionIndex(label, options);
  const known = dropUnknown(selected, index);
  if (options.length <= maxPills) {
    const value = known === 'all' ? options.map(option => option.value) : known;
    return (
      <ChoicePills
        selectionMode="multiple"
        label={label}
        options={options}
        value={value}
        {...(isDisabled ? {isDisabled: true as const} : {onChange: change})}
      />
    );
  }
  const classes = choicePills();
  const summary = computeSummary(known, options, index);
  // Only the button fades, as it says itself, so the name above stays legible.
  return (
    <fieldset className={classes.root}>
      <legend className={classes.legend}>{label}</legend>
      <PopoverTrigger isOpen={isOpen} onOpenChange={isOpening => setIsOpen(isOpening && !isDisabled)}>
        <Button
          size="sm"
          labelOverflow="truncates"
          isDisabled={isDisabled}
          aria-label={`${label}: ${summary}`}
        >
          {summary}
          <Icon glyph={chevronDownGlyph} size="label" />
        </Button>
        <Popover label={label} placement="bottom start" fit="snug">
          <OptionList label={label} options={options} index={index} selected={known} onChange={change} />
        </Popover>
      </PopoverTrigger>
    </fieldset>
  );
}

/**
 * The search, the rows it matches, and the actions on them. The search starts empty at each opening. The
 * search keeps focus, and the arrow keys move a virtual focus through the rows, scrolling them in. The
 * rows follow the search at a lower priority than typing, so the field keeps up with every key.
 */
function OptionList({label, options, index, selected, onChange}: ListProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const {contains} = useFilter({sensitivity: 'base'});
  const shown = computeShown(options, deferredQuery, contains);
  const isTouchScreen = window.matchMedia(COARSE_POINTER_QUERY).matches;
  const changeShown = (keys: Selection): void => {
    if (keys === 'all') {
      onChange(pickShown(selected, index, shown));
      return;
    }
    onChange(replaceShown(selected, options, index, shown, new Set([...keys].map(String))));
  };
  const classes = multiSelect();
  return (
    <div className={classes.panel}>
      <Autocomplete>
        <SearchField
          label={`Search ${label}`}
          placeholder="Search"
          value={query}
          onChange={setQuery}
          autoFocus={!isTouchScreen}
        />
        <Virtualizer layout={ListLayout} layoutOptions={{estimatedRowSize: ROW_ESTIMATE_PX}}>
          <ListBox
            aria-label={label}
            className={classes.list}
            items={shown.list}
            selectionMode="multiple"
            selectedKeys={selected}
            onSelectionChange={changeShown}
            escapeKeyBehavior="none"
            renderEmptyState={() => <p className={classes.empty}>No matches</p>}
          >
            {option => <OptionRow option={option} />}
          </ListBox>
        </Virtualizer>
      </Autocomplete>
      <ShownActions options={options} index={index} shown={shown} selected={selected} onChange={onChange} />
    </div>
  );
}

function OptionRow({option}: {option: MultiSelectOption}) {
  const classes = multiSelect();
  const box = checkbox();
  return (
    <ListBoxItem id={option.value} textValue={option.label} className={classes.row}>
      <span className={box.box}>
        <Icon glyph={checkGlyph} className={box.mark} />
      </span>
      {option.swatch === undefined ? undefined : (
        <span
          className={choicePills().swatch}
          style={{[SWATCH_COLOR_VAR]: option.swatch} as CSSProperties}
          aria-hidden="true"
        />
      )}
      <span className={classes.words}>{option.label}</span>
    </ListBoxItem>
  );
}

/** Picks or clears every shown option. With every option shown, picking them all is `all`. */
function ShownActions({
  options,
  index,
  shown,
  selected,
  onChange
}: {
  options: readonly MultiSelectOption[];
  index: OptionIndex;
  shown: ShownOptions;
  selected: MultiSelection;
  onChange: (selected: MultiSelection) => void;
}) {
  return (
    <div className={multiSelect().actions}>
      <Button
        variant="quiet"
        size="sm"
        isDisabled={!checkCanPick(selected, shown)}
        onPress={() => onChange(pickShown(selected, index, shown))}
      >
        Select all
      </Button>
      <Button
        variant="quiet"
        size="sm"
        isDisabled={!checkCanClear(selected, shown)}
        onPress={() => onChange(clearShown(selected, options, shown))}
      >
        Clear
      </Button>
    </div>
  );
}
