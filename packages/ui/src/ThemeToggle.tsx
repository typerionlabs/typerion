import {useEffect} from 'react';
import type {ComponentProps} from 'react';
import {Focusable} from 'react-aria-components';

import {themeDarkGlyph, themeLightGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {
  checkThemeScript,
  computeThemeToggleLabel,
  THEME_TOGGLE_ATTRIBUTE,
  useShownTheme
} from '#/themeScript.ts';
import {Tooltip} from '#/Tooltip.tsx';
import {css, cx} from '#styled-system/css/index.js';
import {button, themeToggle} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

/** Firefox keeps a button's state across a reload, which would no longer match the server's markup. */
const KEEP_SERVER_STATE = {autoComplete: 'off', [THEME_TOGGLE_ATTRIBUTE]: ''};

/*
 * Components.
 */

/**
 * Flips the page between light and dark. `THEME_SCRIPT` handles its presses, and CSS shows the face
 * and the name for the theme the page shows, so it works from the server's markup, before the page's
 * code loads. Its name shows as a tooltip once that code runs.
 */
export function ThemeToggle() {
  const label = computeThemeToggleLabel(useShownTheme());
  useEffect(checkThemeScript, []);
  return (
    <Tooltip label={label}>
      <Focusable>
        <ToggleFace
          className={cx(button({element: 'native', shape: 'icon'}), themeToggle())}
          type="button"
          {...KEEP_SERVER_STATE}
        >
          <Icon glyph={themeLightGlyph} />
          <Icon glyph={themeDarkGlyph} />
          <span className={css({srOnly: true})}>{computeThemeToggleLabel('light')}</span>
          <span className={css({srOnly: true})}>{computeThemeToggleLabel('dark')}</span>
        </ToggleFace>
      </Focusable>
    </Tooltip>
  );
}

/** The native button under its tooltip, which takes the tooltip's handlers but not its description. */
function ToggleFace(props: ComponentProps<'button'>) {
  return <button {...props} aria-describedby={undefined} />;
}
