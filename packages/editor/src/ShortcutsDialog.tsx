import {Dialog, KeyboardShortcut} from '@typerionlabs/ui';
import {useId} from 'react';

import {listStandardShortcuts} from '#/editorKeymap.ts';
import {EDITOR_SEQUENCES, SHORTCUTS} from '#/shortcuts.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const GROUPS = ['Running cells', 'Editing', 'Moving around code', 'The app'] as const;

/*
 * Components.
 */

/** The same named shortcuts the app and cell editors register. */
export function ShortcutsDialog({
  isOpen,
  onOpenChange
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const headingId = useId();
  const shortcuts = [
    ...Object.values(SHORTCUTS),
    ...Object.values(EDITOR_SEQUENCES),
    ...listStandardShortcuts()
  ];
  return (
    <Dialog title="Keyboard shortcuts" isOpen={isOpen} onOpenChange={onOpenChange}>
      <div className={css({display: 'grid', gap: 'page.gap'})}>
        {GROUPS.map((group, index) => (
          <section
            key={group}
            aria-labelledby={`${headingId}-${index}`}
            className={css({display: 'grid', gap: 'field.gap'})}
          >
            <h3
              id={`${headingId}-${index}`}
              className={css({margin: 'none', fontSize: 'label', fontWeight: 'sectionHeading'})}
            >
              {group}
            </h3>
            <ul
              className={css({
                listStyle: 'none',
                margin: 'none',
                padding: 'none',
                display: 'grid',
                gap: 'field.gap'
              })}
            >
              {shortcuts
                .filter(shortcut => shortcut.group === group)
                .map(shortcut => (
                  <li
                    key={shortcut.label}
                    className={css({
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      gap: 'control.gap',
                      minWidth: 'none',
                      fontSize: 'label',
                      lineHeight: 'body'
                    })}
                  >
                    <span className={css({minWidth: 'none', overflowWrap: 'anywhere'})}>
                      {shortcut.label}
                    </span>
                    <span
                      className={css({
                        display: 'inline-flex',
                        alignItems: 'baseline',
                        gap: 'control.gap',
                        color: 'text.muted'
                      })}
                    >
                      {shortcut.keys.map((key, index) => (
                        <span key={key}>
                          {index > 0 && <span> then </span>}
                          <KeyboardShortcut shortcut={key} exposure="content" />
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
