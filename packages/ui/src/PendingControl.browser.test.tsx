/// <reference lib="es2024.promise" />

import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {IconButton} from '#/IconButton.tsx';

type PendingFrame = {
  busy: string | null;
  opacity: number;
  spinner: string | undefined;
  glyph: string | undefined;
  box: DOMRect;
};

/*
 * Tests.
 */

for (const kind of ['icon and label', 'icon only', 'label only'] as const) {
  test(`${kind} shows pending feedback in the first frame after pointer release`, async () => {
    const work = Promise.withResolvers<void>();
    const screen = await render(<PendingControl kind={kind} work={work.promise} />);
    const control = screen.getByRole('button').element();
    const before = control.getBoundingClientRect().toJSON();
    const read = () => {
      const progress = control.querySelector('[data-button-progress]');
      const glyph = progress?.previousElementSibling;
      return {
        busy: control.getAttribute('aria-busy'),
        opacity: Number(getComputedStyle(control).opacity),
        spinner: progress === null ? undefined : getComputedStyle(progress).opacity,
        glyph: glyph === undefined || glyph === null ? undefined : getComputedStyle(glyph).opacity,
        box: control.getBoundingClientRect().toJSON()
      };
    };
    const frame = Promise.withResolvers<PendingFrame>();
    control.addEventListener('pointerup', () => requestAnimationFrame(() => frame.resolve(read())), {
      once: true
    });
    await userEvent.click(control);
    const first = await frame.promise;
    expect(first.busy).toBe('true');
    expect(first.opacity).toBeLessThan(1);
    expect(first.box).toEqual(before);
    if (kind !== 'label only') {
      expect(first.spinner).toBe('1');
    }
    if (kind === 'icon and label' || kind === 'icon only') {
      expect(first.glyph).toBe('0');
    }
    work.resolve();
    await new Promise(requestAnimationFrame);
    expect(control.getAttribute('aria-busy')).toBeNull();
    expect(read().spinner).toBeUndefined();
    expect(control.getBoundingClientRect().toJSON()).toEqual(before);
  });
}

/*
 * Components.
 */

function PendingControl({
  kind,
  work
}: {
  kind: 'icon and label' | 'icon only' | 'label only';
  work: Promise<void>;
}) {
  const [isPending, setIsPending] = useState(false);
  const start = () => {
    setIsPending(true);
    void work.then(() => setIsPending(false));
  };
  if (kind === 'icon only') {
    return <IconButton glyph={checkGlyph} label="Publish" isPending={isPending} onPress={start} />;
  }
  return (
    <Button isPending={isPending} onPress={start}>
      {kind === 'icon and label' && <Icon glyph={checkGlyph} />}Publish
    </Button>
  );
}
