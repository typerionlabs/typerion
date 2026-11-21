import {createSlice} from '@reduxjs/toolkit';
import type {PayloadAction} from '@reduxjs/toolkit';
import {picklist, safeParse} from 'valibot';

/*
 * Types.
 */

export type KeyBindings = 'standard' | 'vim';

/*
 * Constants.
 */

const initialState: {readonly keyBindings: KeyBindings; readonly hasLoaded: boolean} = {
  keyBindings: 'standard',
  hasLoaded: false
};

/*
 * Schemas.
 */

const KeyBindingsSchema = picklist(['standard', 'vim']);

/*
 * Slice.
 */

export const preferencesSlice = createSlice({
  name: 'preferences',
  initialState,
  reducers: {
    preferencesLoaded: (state, action: PayloadAction<KeyBindings>) => {
      state.keyBindings = action.payload;
      state.hasLoaded = true;
    },
    keyBindingsChanged: (state, action: PayloadAction<KeyBindings>) => {
      state.keyBindings = action.payload;
    }
  },
  selectors: {selectKeyBindings: state => state.keyBindings}
});

export const {keyBindingsChanged, preferencesLoaded} = preferencesSlice.actions;

/*
 * Selectors.
 */

export const {selectKeyBindings} = preferencesSlice.selectors;

/*
 * Helpers.
 */

/** Unrecognized stored choices retain the standard editor rather than enabling unexpected keys. */
export function readStoredKeyBindings(value: unknown): KeyBindings {
  const result = safeParse(KeyBindingsSchema, value);
  return result.success ? result.output : 'standard';
}
