import {useEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Tab, TabList, TabPanel, Tabs} from 'react-aria-components';

import {breakpoints} from '#/breakpoints.ts';
import {Button} from '#/Button.tsx';
import {chevronRightGlyph, previousGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import type {Glyph} from '#/Icon.tsx';
import {readMediaQuery} from '#/lib/mediaQuery.ts';
import {sectionNavigation} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type NavigationSection = {
  readonly id: string;
  readonly label: string;
  readonly glyph?: Glyph;
  readonly children: ReactNode;
};

/*
 * Components.
 */

/** A section sidebar that becomes a list and one detail panel on a phone. */
export function SectionNavigation({
  label,
  sections,
  selected,
  onChange
}: {
  label: string;
  sections: readonly NavigationSection[];
  /** `undefined` opens the first section on desktop and the section list on a phone. */
  selected: string | undefined;
  onChange: (section: string | undefined) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const shouldRestoreFocus = useRef(false);
  const [lastSection, setLastSection] = useState(selected);
  const classes = sectionNavigation();
  const sectionId = selected ?? lastSection;
  const current = sections.find(section => section.id === sectionId) ?? sections[0];
  useEffect(() => {
    if (!readMediaQuery(`(width < ${breakpoints.panelSheet})`)?.matches) {
      return;
    }
    // React Aria finishes the press before focus leaves the now-hidden list or Back button. An addressed
    // section's focus never scrolls, since a sheet still sliding in would stop where the panel first shows.
    const frame = window.requestAnimationFrame(() => {
      if (shouldRestoreFocus.current) {
        shouldRestoreFocus.current = false;
        root.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
      } else if (selected !== undefined) {
        root.current?.querySelector<HTMLElement>('[role="tabpanel"]')?.focus({preventScroll: true});
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selected]);
  if (current === undefined) {
    throw new Error('Section navigation needs at least one section.');
  }
  return (
    <Tabs
      ref={root}
      className={classes.root}
      orientation="vertical"
      selectedKey={current.id}
      onSelectionChange={key => onChange(String(key))}
      data-detail={selected !== undefined || undefined}
    >
      <TabList aria-label={label} className={classes.list}>
        {sections.map(section => (
          <Tab key={section.id} id={section.id} className={classes.item} onPress={() => onChange(section.id)}>
            {section.glyph !== undefined && <Icon glyph={section.glyph} />}
            <span className={classes.label}>{section.label}</span>
            <span className={classes.chevron}>
              <Icon glyph={chevronRightGlyph} />
            </span>
          </Tab>
        ))}
      </TabList>
      <div className={classes.detail}>
        <div className={classes.back}>
          <Button
            variant="quiet"
            onPress={() => {
              shouldRestoreFocus.current = true;
              setLastSection(current.id);
              onChange(undefined);
            }}
          >
            <Icon glyph={previousGlyph} /> All sections
          </Button>
        </div>
        {sections.map(section => (
          <TabPanel key={section.id} id={section.id} className={classes.panel}>
            <h3 className={classes.heading}>{section.label}</h3>
            {section.children}
          </TabPanel>
        ))}
      </div>
    </Tabs>
  );
}
