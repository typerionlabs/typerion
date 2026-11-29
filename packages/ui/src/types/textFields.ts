export type TextEntryProps = {
  label: string;
  labelPlacement?: 'above' | 'inline';
  value: string;
  onChange: (value: string) => void;
  /** What the browser may fill in, such as `email`, or `off` for a value only this field knows. */
  autoComplete: string;
  description?: string;
  /** What's wrong with the value, shown in the description's place and announced. */
  problem?: string;
  isRequired?: boolean;
  minLength?: number;
  name?: string;
  /** A hint of what to type, shown while the field is empty. Never the field's only name. */
  placeholder?: string;
  isDisabled?: boolean;
  /** Shows a value to read, select and copy, in the tab order, which typing never changes. */
  isReadOnly?: boolean;
};
