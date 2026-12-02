import {act} from 'react';
import {hydrateRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {expect, test} from 'vitest';

import {closeGlyph} from '#/glyphs.tsx';
import {KeyboardPlatformProvider} from '#/KeyboardPlatformProvider.tsx';
import {KeyboardShortcut} from '#/KeyboardShortcut.tsx';
import {NativeIconButton} from '#/NativeButton.tsx';

/*
 * Tests.
 */

test.each([
  {platform: 'mac', shortcut: 'Meta+W', label: '⌘W'},
  {platform: 'windows', shortcut: 'Control+W', label: 'Ctrl+W'}
] as const)('keeps the $platform request binding through hydration', async ({platform, shortcut, label}) => {
  const content = (
    <KeyboardPlatformProvider platform={platform}>
      <NativeIconButton glyph={closeGlyph} label="Close" shortcut="Mod+W" onPress={() => {}} />
      <KeyboardShortcut shortcut="Mod+W" />
    </KeyboardPlatformProvider>
  );
  const container = document.createElement('div');
  container.innerHTML = renderToString(content);
  document.body.append(container);
  const button = container.querySelector('button')!;
  expect(button.getAttribute('aria-keyshortcuts')).toBe(shortcut);
  expect(container.textContent).toBe(label);
  const errors: unknown[] = [];
  const root = hydrateRoot(container, content, {onRecoverableError: error => errors.push(error)});
  try {
    await act(async () => {});
    expect(container.querySelector('button')).toBe(button);
    expect(button.getAttribute('aria-keyshortcuts')).toBe(shortcut);
    expect(container.textContent).toBe(label);
    expect(errors).toEqual([]);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
