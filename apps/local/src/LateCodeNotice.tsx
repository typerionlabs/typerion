import {LATE_CODE_FAILED_EVENT} from '@typerionlabs/ui';
import {useEffect, useState} from 'react';

import {css} from '#styled-system/css/index.js';
import {link} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

/**
 * What the page says once a part of it couldn't load its code, as after the app is updated under an open
 * page. It only offers the reload, since the page may hold an author's typing. Its live region is there
 * from the start, so the words are announced as they arrive.
 */
export function LateCodeNotice() {
  const [isShown, setIsShown] = useState(false);
  useEffect(() => {
    const show = (): void => setIsShown(true);
    window.addEventListener(LATE_CODE_FAILED_EVENT, show);
    return () => window.removeEventListener(LATE_CODE_FAILED_EVENT, show);
  }, []);
  return (
    <div role="status" className={notice} data-shown={isShown ? '' : undefined}>
      {isShown && (
        <>
          This page couldn’t finish loading.{' '}
          <a
            className={link({variant: 'prose', placement: 'standalone'})}
            href={window.location.href}
            onClick={event => {
              event.preventDefault();
              window.location.reload();
            }}
          >
            Reload
          </a>
        </>
      )}
    </div>
  );
}

/*
 * Styles.
 */

const notice = css({
  position: 'fixed',
  left: 'floating.center',
  bottom: 'floating.edge',
  transform: 'translateX(-50%)',
  zIndex: 'statusBar.message',
  width: 'contentMax',
  maxWidth: 'calc(100vw - token(spacing.floating.window))',
  boxSizing: 'border-box',
  paddingBlock: 'floating.block',
  paddingInline: 'floating.edge',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderColor: 'border',
  borderRadius: 'popover',
  boxShadow: 'popover',
  fontSize: 'note',
  color: 'text',
  '&:not([data-shown])': {srOnly: true}
});
