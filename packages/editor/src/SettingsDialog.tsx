import {
  Button,
  chooseTheme,
  Dialog,
  SegmentedControl,
  Switch,
  themeDarkGlyph,
  themeLightGlyph,
  useShownTheme
} from '@typerionlabs/ui';
import type {SegmentOption} from '@typerionlabs/ui';
import {useId} from 'react';

import {useKeyBindings} from '#/keyBindings.ts';
import {keyBindingsChanged} from '#/state/preferences.ts';
import {useEditorDispatch} from '#/state/store.ts';
import {css} from '#styled-system/css/index.js';

const THEMES: readonly SegmentOption<'light' | 'dark'>[] = [
  {id: 'light', label: 'Light', icon: themeLightGlyph},
  {id: 'dark', label: 'Dark', icon: themeDarkGlyph}
];

/** Browser-local preferences need no account or hosted service. */
export function SettingsDialog({
  isOpen,
  onOpenChange
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const hintId = useId();
  const keyBindings = useKeyBindings();
  const dispatch = useEditorDispatch();
  const shownTheme = useShownTheme();
  return (
    <Dialog
      title="Settings"
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      actions={<Button slot="close">Done</Button>}
    >
      <section className={section} aria-labelledby={`${hintId}-appearance`}>
        <h3 className={sectionHeading} id={`${hintId}-appearance`}>
          Appearance
        </h3>
        <SegmentedControl label="Appearance" options={THEMES} selected={shownTheme} onChange={chooseTheme} />
        <p className={settingHint}>Until you choose, the page follows your system&apos;s.</p>
      </section>
      <section className={section} aria-labelledby={`${hintId}-editor`}>
        <h3 className={sectionHeading} id={`${hintId}-editor`}>
          Editor
        </h3>
        <Switch
          isSelected={keyBindings === 'vim'}
          onChange={isOn => dispatch(keyBindingsChanged(isOn ? 'vim' : 'standard'))}
          aria-describedby={hintId}
        >
          Vim key bindings
        </Switch>
        <p className={settingHint} id={hintId}>
          At a cell&apos;s first or last line, j and k move to the next cell.
        </p>
      </section>
    </Dialog>
  );
}

const section = css({display: 'flex', flexDirection: 'column', gap: 'field.gap', marginBlock: 'dialog.gap'});
const sectionHeading = css({fontSize: 'label', fontWeight: 'settingHeading'});
const settingHint = css({fontSize: 'hint', color: 'text.muted'});
