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
import {useAppDispatch} from '#/state/app.ts';
import {keyBindingsChanged} from '#/state/preferences.ts';
import type {EditorHost} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

const THEMES: readonly SegmentOption<'light' | 'dark'>[] = [
  {id: 'light', label: 'Light', icon: themeLightGlyph},
  {id: 'dark', label: 'Dark', icon: themeDarkGlyph}
];

/** Browser preferences with optional application sections. */
export function SettingsDialog({
  isOpen,
  onOpenChange,
  sections
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  sections?: NonNullable<EditorHost['slots']>['settings'];
}) {
  const hintId = useId();
  const keyBindings = useKeyBindings();
  const dispatch = useAppDispatch();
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
      {sections?.map((extra, index) => (
        <section className={section} aria-labelledby={`${hintId}-extra-${index}`} key={extra.label}>
          <h3 className={sectionHeading} id={`${hintId}-extra-${index}`}>
            {extra.label}
          </h3>
          {extra.render({onClose: () => onOpenChange(false)})}
        </section>
      ))}
    </Dialog>
  );
}

const section = css({display: 'flex', flexDirection: 'column', gap: 'field.gap', marginBlock: 'dialog.gap'});
const sectionHeading = css({fontSize: 'label', fontWeight: 'settingHeading'});
const settingHint = css({fontSize: 'hint', color: 'text.muted'});
