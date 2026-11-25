import {
  Button,
  chooseTheme,
  Dialog,
  SectionNavigation,
  SegmentedControl,
  settingsGlyph,
  Sheet,
  Switch,
  themeDarkGlyph,
  themeLightGlyph,
  useIsSidePanelSheet,
  useShownTheme
} from '@typerionlabs/ui';
import type {SegmentOption} from '@typerionlabs/ui';
import {useId} from 'react';

import {useKeyBindings} from '#/keyBindings.ts';
import {useAppDispatch} from '#/state/app.ts';
import {keyBindingsChanged} from '#/state/preferences.ts';
import type {EditorHost} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const THEMES: readonly SegmentOption<'light' | 'dark'>[] = [
  {id: 'light', label: 'Light', icon: themeLightGlyph},
  {id: 'dark', label: 'Dark', icon: themeDarkGlyph}
];

/*
 * Components.
 */

/** Browser preferences with optional application sections, addressed by `#settings/<id>`. */
export function SettingsDialog({
  isOpen,
  onOpenChange,
  onExited,
  sections,
  selected,
  onSectionChange
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onExited: () => void;
  sections: NonNullable<EditorHost['slots']>['settings'];
  selected: string | undefined;
  onSectionChange: (section: string | undefined) => void;
}) {
  const hasSections = sections !== undefined && sections.length > 0;
  const isSheet = useIsSidePanelSheet();
  const headingId = useId();
  const content = hasSections ? (
    <SectionNavigation
      label="Settings sections"
      selected={selected}
      onChange={onSectionChange}
      sections={[
        {id: 'general', label: 'General', glyph: settingsGlyph, children: <GeneralSettings />},
        ...sections.map(extra => ({
          id: extra.id,
          label: extra.label,
          glyph: extra.glyph,
          children: extra.render({onClose: () => onOpenChange(false)})
        }))
      ]}
    />
  ) : (
    <div className={sheetBody}>
      <GeneralSettings />
    </div>
  );
  if (isSheet) {
    return (
      <Sheet side="end" isOpen={isOpen} onOpenChange={onOpenChange} onExited={onExited} label={{headingId}}>
        <h2 id={headingId} className={sheetHeading}>
          Settings
        </h2>
        {content}
        <div className={sheetActions}>
          <Button onPress={() => onOpenChange(false)}>Done</Button>
        </div>
      </Sheet>
    );
  }
  return (
    <Dialog
      title="Settings"
      size={hasSections ? 'sections' : 'standard'}
      isOpen={isOpen}
      onOpenChange={next => {
        onOpenChange(next);
        if (!next) {
          onExited();
        }
      }}
      actions={<Button slot="close">Done</Button>}
    >
      {content}
    </Dialog>
  );
}

function GeneralSettings() {
  const hintId = useId();
  const keyBindings = useKeyBindings();
  const dispatch = useAppDispatch();
  const shownTheme = useShownTheme();
  return (
    <>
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
    </>
  );
}

/*
 * Styles.
 */

const section = css({display: 'flex', flexDirection: 'column', gap: 'field.gap', marginBlock: 'dialog.gap'});
const sectionHeading = css({fontSize: 'label', fontWeight: 'settingHeading'});
const settingHint = css({fontSize: 'hint', color: 'text.muted'});
const sheetHeading = css({
  fontFamily: 'heading',
  fontSize: 'dialogHeading',
  fontWeight: 'heading',
  paddingBottom: 'dialog.gap',
  borderBottomWidth: 'control',
  borderBottomStyle: 'solid',
  borderBottomColor: 'border'
});
const sheetBody = css({flex: '1', minHeight: 'none', overflowY: 'auto'});
const sheetActions = css({display: 'flex', justifyContent: 'flex-end'});
