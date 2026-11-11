import {Input, SearchField as AriaSearchField} from 'react-aria-components';

import {searchField} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type SearchFieldProps = {
  /** What a screen reader calls it, such as "Search orbits". */
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** What it searches, shown while it's empty, such as "Id, title or email". */
  placeholder?: string;
  isDisabled?: boolean;
  /** Takes focus as it mounts, as the search at the top of a list that just opened. */
  autoFocus?: boolean;
};

/*
 * Components.
 */

export function SearchField({label, isDisabled = false, placeholder, ...props}: SearchFieldProps) {
  const classes = searchField();
  return (
    <AriaSearchField {...props} className={classes.root} aria-label={label} isDisabled={isDisabled}>
      <Input className={classes.input} placeholder={placeholder} />
    </AriaSearchField>
  );
}
