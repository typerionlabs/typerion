import type {KeyBindings} from '#/state/preferences.ts';

export type Preferences = {
  readonly theme?: 'light' | 'dark';
  readonly keyBindings?: KeyBindings;
};

export type PreferenceChange =
  | {readonly key: 'theme'; readonly value: 'light' | 'dark' | undefined}
  | {readonly key: 'keyBindings'; readonly value: KeyBindings};
