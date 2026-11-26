import {
  closeGlyph,
  chooseTheme,
  Dialog,
  IconButton,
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
import {use, useId} from 'react';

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
  onNavigate,
  sections,
  prepare,
  selected,
  onSectionChange
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onExited: () => void;
  onNavigate: () => void;
  sections: NonNullable<EditorHost['slots']>['settings'];
  prepare: NonNullable<EditorHost['slots']>['prepareSettings'];
  selected: string | undefined;
  onSectionChange: (section: string | undefined) => void;
}) {
  const hasSections = sections !== undefined && sections.length > 0;
  const isSheet = useIsSidePanelSheet();
  const headingId = useId();
  if (prepare !== undefined) {
    use(prepare());
  }
  /** @sideEffect Changes Settings visibility. */
  const changeOpen = (isNextOpen: boolean): void => {
    onOpenChange(isNextOpen);
    if (!isNextOpen && !isSheet) {
      onExited();
    }
  };
  const content = hasSections ? (
    <SectionNavigation
      label="Settings sections"
      selected={selected}
      onChange={onSectionChange}
      sections={[
        {
          id: 'general',
          label: 'General',
          glyph: settingsGlyph,
          children: <GeneralSettings headingLevel="h4" />
        },
        ...sections.map(extra => ({
          id: extra.id,
          label: extra.label,
          glyph: extra.glyph,
          children: extra.render({onClose: () => changeOpen(false), onNavigate})
        }))
      ]}
    />
  ) : (
    <GeneralSettings headingLevel="h3" />
  );
  if (isSheet) {
    return (
      <Sheet
        side="end"
        layout="edge"
        isOpen={isOpen}
        onOpenChange={changeOpen}
        onExited={onExited}
        label={{headingId}}
      >
        <div className={sheetHeader}>
          <h2 id={headingId} className={sheetHeading}>
            Settings
          </h2>
          <IconButton
            glyph={closeGlyph}
            label="Close dialog"
            variant="quiet"
            onPress={() => changeOpen(false)}
          />
        </div>
        {hasSections ? content : <div className={sheetBody}>{content}</div>}
      </Sheet>
    );
  }
  return (
    <Dialog
      title="Settings"
      size={hasSections ? 'sections' : 'standard'}
      isOpen={isOpen}
      onOpenChange={changeOpen}
    >
      {content}
    </Dialog>
  );
}

function GeneralSettings({headingLevel: Heading}: {headingLevel: 'h3' | 'h4'}) {
  const hintId = useId();
  const keyBindings = useKeyBindings();
  const dispatch = useAppDispatch();
  const shownTheme = useShownTheme();
  return (
    <>
      <section className={section} aria-labelledby={`${hintId}-appearance`}>
        <Heading className={sectionHeading} id={`${hintId}-appearance`}>
          Appearance
        </Heading>
        <SegmentedControl label="Appearance" options={THEMES} selected={shownTheme} onChange={chooseTheme} />
        <p className={settingHint}>Until you choose, the page follows your system&apos;s.</p>
      </section>
      <section className={section} aria-labelledby={`${hintId}-editor`}>
        <Heading className={sectionHeading} id={`${hintId}-editor`}>
          Editor
        </Heading>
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
const sheetHeader = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'dialog.gap',
  flexShrink: '0',
  padding: 'sheet',
  borderBottomWidth: 'control',
  borderBottomStyle: 'solid',
  borderBottomColor: 'border'
});
const sheetHeading = css({
  flex: '1',
  minWidth: 'none',
  fontFamily: 'heading',
  fontSize: 'dialogHeading',
  fontWeight: 'heading'
});
const sheetBody = css({
  flex: '1',
  minHeight: 'none',
  overflowY: 'auto',
  scrollbarGutter: 'stable',
  padding: 'sheet'
});
