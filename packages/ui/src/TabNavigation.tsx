import {useRef} from 'react';
import {Link as AriaLink} from 'react-aria-components';

import {useLinkActivation, useLinkPreload} from '#/LinkProvider.tsx';
import {useIndicatorPlace} from '#/useIndicatorPlace.ts';
import {tabBar} from '#styled-system/recipes/index.js';

export type NavigationLink = {readonly href: string; readonly label: string};

/** Page links with the panel tabs' appearance, without panel-selection semantics. */
export function TabNavigation({
  label,
  links,
  currentHref
}: {
  label: string;
  links: readonly NavigationLink[];
  currentHref: string;
}) {
  const classes = tabBar();
  const barRef = useRef<HTMLDivElement>(null);
  useIndicatorPlace(barRef, currentHref, links);
  return (
    <nav aria-label={label} className={classes.root}>
      <div ref={barRef} className={classes.bar}>
        {links.map(link => (
          <PageLink key={link.href} link={link} currentHref={currentHref} />
        ))}
        <span className={classes.indicator} aria-hidden="true" data-tab-indicator="" />
      </div>
    </nav>
  );
}

function PageLink({link, currentHref}: {link: NavigationLink; currentHref: string}) {
  const intent = useLinkPreload(link);
  const activation = useLinkActivation(link);
  return (
    <AriaLink
      href={link.href}
      aria-current={link.href === currentHref ? 'page' : undefined}
      {...intent}
      ref={activation}
      className={tabBar().tab}
    >
      {link.label}
    </AriaLink>
  );
}
