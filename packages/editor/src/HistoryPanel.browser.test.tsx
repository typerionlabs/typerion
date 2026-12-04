import '#/index.css';
import {onlineManager, QueryClient} from '@tanstack/react-query';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import {checkGlyph, Icon, StatusDot} from '@typerionlabs/ui';
import {menu} from '@typerionlabs/ui/recipes';
import axe from 'axe-core';
import {StrictMode} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {readVersionValue} from '#/browserStore.fixture.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {createHistoryDraft} from '#/history.fixture.ts';
import {createHistoryCapacityDraft, HISTORY_CAPACITY} from '#/historyCapacity.fixture.ts';
import {HistoryMarkerContents} from '#/HistoryMarkerContents.fixture.tsx';
import {HistoryContext, HistoryPanel} from '#/HistoryPanel.tsx';
import {forgetFreshNotebook, markFreshNotebook} from '#/lib/freshNotebooks.ts';
import type {DraftSlots, HistoryVersionSlotProps} from '#/types/draftActions.ts';
import type {NotebookVersion, NotebookVersionAnswer} from '#/types/host.ts';
import {resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

const WAIT_MS = 30_000;
const DISPLAY_LABEL = '<Agent> with a very long registered name '.repeat(8);
const MARKER_LABEL = 'Published';
const MARKED_VERSION_ID = '3';
const TOOLTIP_NOTE = 'Retained copy';
const HISTORY_CAPTURED_AT = new Date('2026-11-30T00:28:00').getTime();
const HISTORY_GAP_PX = 6;
const MINUTE_MS = 60_000;

/*
 * Tests.
 */

test('preloads metadata with the notebook and omits History when the store has no versions', async () => {
  await resizeViewport(1700);
  const fixture = await createHistoryDraft(0);
  onTestFinished(async () => {
    await fixture.store.remove(fixture.id);
  });
  const pending = createDeferred<NotebookVersionAnswer<readonly NotebookVersion[]>>();
  const list = vi.spyOn(fixture.store.versions!, 'list').mockReturnValue(pending.promise);
  const opened = vi.spyOn(fixture.store, 'open');
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <AppProvider host={fixture.host} queryClient={client}>
      <DraftPage id={fixture.id} />
    </AppProvider>
  );
  await vi.waitFor(() => {
    expect(opened).toHaveBeenCalled();
    expect(list).toHaveBeenCalled();
  });
  expect(document.querySelector('[data-history-version]')).toBeNull();
  pending.resolve({kind: 'ok', value: []});
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await expect.element(trigger, {timeout: WAIT_MS}).toBeEnabled();
  await trigger.click();
  await expect.element(screen.getByRole('button', {name: 'Current draft'})).toBeVisible();
  await screen.unmount();
  const store = {...fixture.store, versions: undefined};
  const without = await render(
    <AppProvider host={{...fixture.host, store}} queryClient={new QueryClient()}>
      <DraftPage id={fixture.id} />
    </AppProvider>
  );
  await expect.element(without.getByRole('textbox', {name: 'Title'}), {timeout: WAIT_MS}).toBeVisible();
  await expect.element(without.getByRole('button', {name: 'History', exact: true})).not.toBeInTheDocument();
  list.mockRestore();
});

test('a freshly created notebook keeps its real editor while only History waits for metadata', async () => {
  await resizeViewport(1700);
  const fixture = await createHistoryDraft(0);
  markFreshNotebook(fixture.store, (await fixture.store.open(fixture.id))!, undefined);
  onTestFinished(async () => {
    forgetFreshNotebook(fixture.store, fixture.id);
    await fixture.store.remove(fixture.id);
  });
  const pending = createDeferred<NotebookVersionAnswer<readonly NotebookVersion[]>>();
  const list = vi.spyOn(fixture.store.versions!, 'list').mockReturnValue(pending.promise);
  onTestFinished(() => list.mockRestore());
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <AppProvider host={fixture.host} queryClient={client}>
      <DraftPage id={fixture.id} />
    </AppProvider>
  );
  await expect.element(screen.getByRole('textbox', {name: 'Source of cell sample'})).toBeVisible();
  expect(document.querySelector('[data-pending-cells]')).toBeNull();
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await expect.element(trigger).toBeDisabled();
  pending.resolve({kind: 'ok', value: []});
  await expect.element(trigger).toBeEnabled();
  await trigger.click();
  await expect.element(screen.getByRole('button', {name: 'Current draft'})).toBeVisible();
});

test('opening metadata fills History even while the separate list is still pending', async () => {
  await resizeViewport(1700);
  const fixture = await createHistoryDraft(3);
  onTestFinished(async () => {
    await fixture.store.remove(fixture.id);
  });
  const versions = await readVersionValue(fixture.store.versions!.list(fixture.id));
  const open = fixture.store.open;
  vi.spyOn(fixture.store, 'open').mockImplementation(async id => {
    const opening = await open(id);
    return opening === undefined ? undefined : {...opening, versions};
  });
  const pending = createDeferred<NotebookVersionAnswer<readonly NotebookVersion[]>>();
  vi.spyOn(fixture.store.versions!, 'list').mockReturnValue(pending.promise);
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <AppProvider host={fixture.host} queryClient={client}>
      <DraftPage id={fixture.id} />
    </AppProvider>
  );
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await expect.element(trigger, {timeout: WAIT_MS}).toBeEnabled();
  await trigger.click();
  await expect.element(screen.getByRole('button', {name: /^Version,/}).first()).toBeVisible();
  expect(screen.getByRole('button', {name: /^Version,/}).elements()).toHaveLength(3);
  pending.resolve({kind: 'ok', value: versions});
});

test('a browser-kept version previews while the browser reports no network', async () => {
  await resizeViewport(1700);
  const fixture = await createHistoryDraft(3);
  onTestFinished(async () => {
    onlineManager.setOnline(true);
    await fixture.store.remove(fixture.id);
  });
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <AppProvider host={fixture.host} queryClient={client}>
      <DraftPage id={fixture.id} />
    </AppProvider>
  );
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await expect.element(trigger, {timeout: WAIT_MS}).toBeEnabled();
  await trigger.click();
  onlineManager.setOnline(false);
  await screen
    .getByRole('button', {name: /^Version,/})
    .first()
    .click();
  await expect.element(screen.getByRole('heading', {name: 'Sampling, step 3'})).toBeVisible();
});

test.each([1700, 390, 320, 232])('labels and markers keep identical row boxes at %i px', async width => {
  await resizeViewport(width);
  const fixture = await createHistoryDraft(3);
  onTestFinished(async () => {
    await fixture.store.remove(fixture.id);
  });
  const versions = (await readVersionValue(fixture.store.versions!.list(fixture.id))).map(version => ({
    ...version,
    reason: 'revert' as const,
    capturedAt: HISTORY_CAPTURED_AT
  }));
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const tree = (decoration: 'plain' | 'actors' | 'labelled') => (
    <AppProvider
      host={{
        ...fixture.host,
        slots:
          decoration === 'plain'
            ? undefined
            : {
                historyVersionMarker: {
                  checkHasColumn: () => true,
                  render: decoration === 'labelled' ? HistoryMarker : () => undefined
                },
                historyVersionStatus: decoration === 'labelled' ? HistoryStatus : undefined
              }
      }}
      queryClient={client}
    >
      <HistoryContext
        value={{
          answer: {
            kind: 'ok',
            value: versions.map(version =>
              decoration === 'plain' ? version : {...version, displayLabel: DISPLAY_LABEL}
            )
          },
          surface: undefined,
          visit: 0,
          startVisit: () => undefined,
          refresh: async () => ({kind: 'ok', value: versions})
        }}
      >
        <HistoryPanel
          key={decoration}
          draft={{notebookId: fixture.id, api: undefined}}
          store={fixture.store}
          isOpen
          onClose={() => undefined}
        />
      </HistoryContext>
    </AppProvider>
  );
  const screen = await render(tree('plain'));
  const rows = screen.getByRole('button', {name: /^Version,/});
  const allRows = screen.getByRole('button', {name: /^(Version,|Current draft)/});
  await expect.element(rows.first()).toBeVisible();
  await vi.waitFor(() =>
    expect(
      document.querySelector('[data-history]')!.closest('section')!.getBoundingClientRect().right
    ).toBeLessThanOrEqual(window.innerWidth)
  );
  const rhythm = document.createElement('div');
  rhythm.className = menu().item;
  document.body.append(rhythm);
  const shared = getComputedStyle(rhythm);
  const padding = Number.parseFloat(shared.paddingTop);
  const radius = shared.borderRadius;
  const heading = document.querySelector('[data-panel-header] h2')!.getBoundingClientRect();
  for (const element of rows.elements()) {
    const box = element.getBoundingClientRect();
    const content = element.querySelector('time')!.getBoundingClientRect();
    expect(getComputedStyle(element).paddingTop).toBe(shared.paddingTop);
    expect(getComputedStyle(element).borderRadius).toBe(radius);
    expect(content.top - box.top).toBeCloseTo(padding, 1);
    expect(box.bottom - content.bottom).toBeCloseTo(padding, 1);
    expect(content.left).toBeCloseTo(heading.left, 1);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  rhythm.remove();
  const rowBoxes = rows.elements().map(element => element.getBoundingClientRect());
  expect(rowBoxes[1]!.top - rowBoxes[0]!.bottom).toBeGreaterThan(0);
  const boxes = allRows.elements().map(element => {
    const {x, y, width, height} = element.getBoundingClientRect();
    return {x, y, width, height};
  });
  await screen.rerender(tree('actors'));
  await expect.element(rows.first()).toHaveAccessibleName(new RegExp('<Agent>'));
  await vi.waitFor(() =>
    expect(
      document.querySelector('[data-history]')!.closest('section')!.getBoundingClientRect().right
    ).toBeLessThanOrEqual(window.innerWidth)
  );
  const unmarkedGeometry = () =>
    rows
      .elements()
      .slice(1)
      .map(element => {
        const actor = element.querySelector('[data-history-actor]')!;
        return [actor.previousElementSibling!, actor].map(part => part.getBoundingClientRect().toJSON());
      });
  const unmarkedBoxes = unmarkedGeometry();
  const expectedGap = Number.parseFloat(
    getComputedStyle(rows.first().element().querySelector('[data-history-actor]')!.parentElement!).columnGap
  );
  await screen.rerender(tree('labelled'));
  await expect.element(rows.first()).toHaveAccessibleName(new RegExp('<Agent>'));
  await vi.waitFor(() =>
    expect(
      document.querySelector('[data-history]')!.closest('section')!.getBoundingClientRect().right
    ).toBeLessThanOrEqual(window.innerWidth)
  );
  expect(
    (await axe.run(document.body, {rules: {'label-content-name-mismatch': {enabled: true}}})).violations
  ).toEqual([]);
  await expect.element(rows.first()).toHaveAccessibleName(new RegExp(MARKER_LABEL));
  expect(
    allRows.elements().map(element => {
      const {x, y, width, height} = element.getBoundingClientRect();
      return {x, y, width, height};
    })
  ).toEqual(boxes);
  const label = rows.first().element().querySelector('[data-history-actor]')!;
  expect(label.querySelector('agent')).toBeNull();
  expect(label.textContent).toBe(DISPLAY_LABEL);
  expect(getComputedStyle(label).display).not.toBe('none');
  expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
  expect(getComputedStyle(label).textOverflow).toBe('ellipsis');
  expect(unmarkedGeometry()).toEqual(unmarkedBoxes);
  for (const element of rows.elements()) {
    const detail = element.querySelector('[data-history-actor]')!.parentElement!;
    expect(Number.parseFloat(getComputedStyle(detail).columnGap)).toBe(expectedGap);
    expect(Number.parseFloat(getComputedStyle(detail).columnGap)).toBe(HISTORY_GAP_PX);
    const parts = Array.from(detail.children).filter(
      part => getComputedStyle(part).display !== 'none' && getComputedStyle(part).position !== 'absolute'
    );
    for (let index = 1; index < parts.length; index++) {
      expect(
        parts[index]!.getBoundingClientRect().left - parts[index - 1]!.getBoundingClientRect().right
      ).toBeCloseTo(expectedGap, 3);
    }
    const heading = element.querySelector('[data-history-status]')!.parentElement!;
    const headingParts = [...heading.children].filter(
      part => getComputedStyle(part).display !== 'none' && part.getBoundingClientRect().width > 0
    );
    for (let index = 1; index < headingParts.length; index++) {
      expect(
        headingParts[index]!.getBoundingClientRect().left -
          headingParts[index - 1]!.getBoundingClientRect().right
      ).toBeCloseTo(expectedGap, 3);
    }
    const status = element.querySelector('[data-history-status]')!.getBoundingClientRect();
    const time = element.querySelector('[data-history-time]')!.getBoundingClientRect();
    if (status.height > 0) {
      expect(status.y + status.height / 2).toBeCloseTo(time.y + time.height / 2, 1);
    }
  }
  const slot = label.previousElementSibling!;
  const glyph = slot.querySelector('svg')!;
  const slotBox = slot.getBoundingClientRect();
  const glyphBox = glyph.getBoundingClientRect();
  expect(glyphBox.width).toBe(12);
  expect(slotBox.width).toBeGreaterThanOrEqual(glyphBox.width);
  expect(glyphBox.right).toBeLessThanOrEqual(slotBox.right);
  expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
  const current = screen.getByRole('button', {name: /^Current draft/});
  await expect.element(current).toHaveAccessibleName(new RegExp(MARKER_LABEL));
  await expect.element(current).not.toHaveAccessibleName(new RegExp(TOOLTIP_NOTE));
  expect(current.element().querySelector('[data-history-marker], [data-history-detail]')).toBeNull();
  const currentBox = current.element().getBoundingClientRect();
  const headingBox = current
    .element()
    .querySelector('[data-history-status]')!
    .parentElement!.getBoundingClientRect();
  expect(headingBox.y + headingBox.height / 2).toBeCloseTo(currentBox.y + currentBox.height / 2, 1);
});

test.each(['en-US', 'de-DE'])(
  'day groups keep one time label and aligned actor columns in %s',
  async locale => {
    await cdp().send('Emulation.setLocaleOverride', {locale});
    onTestFinished(async () => {
      await cdp().send('Emulation.setLocaleOverride', {locale: ''});
    });
    await resizeViewport(232);
    const fixture = await createHistoryDraft(3);
    const now = new Date('2026-12-01T22:37:00').getTime();
    const readNow = vi.spyOn(Date, 'now').mockReturnValue(now);
    onTestFinished(() => readNow.mockRestore());
    const versions = (await readVersionValue(fixture.store.versions!.list(fixture.id))).map(version => ({
      ...version,
      displayLabel: version.id === MARKED_VERSION_ID ? DISPLAY_LABEL : 'You',
      capturedAt:
        version.id === MARKED_VERSION_ID
          ? now - 16 * MINUTE_MS
          : new Date(version.id === '2' ? '2026-11-30T05:02:00' : '2026-11-30T22:27:00').getTime()
    }));
    const client = new QueryClient();
    onTestFinished(async () => {
      client.clear();
      await fixture.store.remove(fixture.id);
    });
    const tree = (kind: 'merged' | 'server') => (
      <AppProvider
        host={{
          ...fixture.host,
          slots: {
            historyVersionMarker: {
              checkHasColumn: () => kind === 'merged',
              render: ({versionId}) => (versionId === '1' ? undefined : <Icon glyph={checkGlyph} size="xs" />)
            },
            historyVersionStatus: HistoryStatus
          }
        }}
        queryClient={client}
      >
        <HistoryContext
          value={{
            answer: {kind: 'ok', value: versions},
            surface: undefined,
            visit: 0,
            startVisit: () => undefined,
            refresh: async () => ({kind: 'ok', value: versions})
          }}
        >
          <HistoryPanel
            draft={{notebookId: fixture.id, api: undefined}}
            store={fixture.store}
            isOpen
            onClose={() => undefined}
          />
        </HistoryContext>
      </AppProvider>
    );
    const screen = await render(tree('merged'));
    const rows = screen.getByRole('button', {name: /^Version,/});
    await expect.element(rows.first()).toBeVisible();
    for (const width of [232, 320, 232]) {
      await resizeViewport(width);
      await vi.waitFor(() => {
        const longActor = rows.first().element().querySelector('[data-history-actor]')!;
        expect(getComputedStyle(longActor).display).not.toBe('none');
        for (const versionRow of rows.elements()) {
          const firstLine = versionRow.querySelector('[data-history-time]')!;
          const marker = versionRow.querySelector('[data-history-marker]')!;
          expect(marker.getBoundingClientRect().left).toBeCloseTo(firstLine.getBoundingClientRect().left, 3);
          expect(firstLine.scrollWidth).toBe(firstLine.clientWidth);
          expect(versionRow.querySelector('[data-history-detail] [data-history-time]')).toBeNull();
        }
        for (const row of rows.elements().slice(1)) {
          const actor = row.querySelector('[data-history-actor]')!;
          expect(getComputedStyle(actor).display).not.toBe('none');
          expect(actor.scrollWidth).toBe(actor.clientWidth);
          expect(actor.clientWidth).toBeGreaterThan(0);
          expect(row.querySelector('[data-history-marker]')!.getBoundingClientRect().width).toBe(12);
          expect(actor.getBoundingClientRect().left).toBeCloseTo(longActor.getBoundingClientRect().left, 3);
        }
      });
    }
    for (const versionRow of rows.elements()) {
      const version = versions.find(item => item.id === versionRow.getAttribute('data-history-version'))!;
      const label =
        version.id === MARKED_VERSION_ID
          ? new Intl.RelativeTimeFormat(locale, {numeric: 'auto'}).format(-16, 'minute')
          : new Intl.DateTimeFormat(locale, {hour: 'numeric', minute: '2-digit'}).format(version.capturedAt);
      expect(versionRow.querySelector('[data-history-time]')!.textContent).toBe(
        label[0]!.toLocaleUpperCase(locale) + label.slice(1)
      );
      const exact = new Intl.DateTimeFormat(locale, {dateStyle: 'full', timeStyle: 'long'}).format(
        version.capturedAt
      );
      const time = versionRow.querySelector('time')!;
      await expect.element(time).toHaveAccessibleName(exact);
      expect(time.hasAttribute('title')).toBe(false);
      await expect.element(versionRow).toHaveAccessibleDescription(exact);
      expect(time.dateTime).toBe(new Date(version.capturedAt).toISOString());
    }
    await expect.element(rows.first()).toHaveAccessibleName(new RegExp('<Agent>'));
    expect(
      (await axe.run(document.body, {rules: {'label-content-name-mismatch': {enabled: true}}})).violations
    ).toEqual([]);
    await screen.rerender(tree('server'));
    expect(document.querySelectorAll('[data-history-marker]')).toHaveLength(0);
    for (const row of rows.elements()) {
      const actor = row.querySelector('[data-history-actor]')!;
      const firstLine = row.querySelector('[data-history-time]')!;
      expect(actor.getBoundingClientRect().left).toBeCloseTo(firstLine.getBoundingClientRect().left, 3);
    }
  }
);

test('row hints follow the same frozen visit through preview, back and reopening History', async () => {
  const marker = {versionId: MARKED_VERSION_ID as string | undefined};
  const snapshots = new Map<number, {readonly versionId: string | undefined}>();
  const readSnapshot = (visit: number) => {
    const previous = snapshots.get(visit);
    if (previous !== undefined) {
      return previous;
    }
    const next = {versionId: marker.versionId};
    snapshots.set(visit, next);
    return next;
  };
  const {screen} = await openHistory(3, {
    historyVersionStatus: ({versionId, visit}) =>
      readSnapshot(visit).versionId === versionId ? (
        <StatusDot tone="accent" label={MARKER_LABEL} />
      ) : undefined,
    historyVersionTooltip: ({versionId, visit}) =>
      readSnapshot(visit).versionId === versionId ? TOOLTIP_NOTE : undefined
  });
  const rows = screen.getByRole('button', {name: /^Version,/});
  const current = screen.getByRole('button', {name: /^Current draft/});
  const first = rows.first();
  await expect.element(first).toHaveAccessibleName(new RegExp(MARKER_LABEL));
  await userEvent.hover(first);
  const tooltip = page.getByRole('tooltip', {includeHidden: true});
  await expect.element(tooltip).toHaveTextContent(TOOLTIP_NOTE);
  expect(page.getByRole('tooltip', {includeHidden: true}).elements()).toHaveLength(1);
  expect(first.element().querySelector('[title]')).toBeNull();
  const exact = first.element().querySelector('time')!.getAttribute('aria-label')!;
  await expect.element(first).toHaveAccessibleDescription(`${exact}. ${TOOLTIP_NOTE}`);
  await userEvent.unhover(first);
  await expect.element(page.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
  current.element().focus();
  await userEvent.keyboard('{Tab}');
  await expect.element(first).toHaveFocus();
  await expect.element(page.getByRole('tooltip', {includeHidden: true})).toMatchTextContent(TOOLTIP_NOTE);
  await userEvent.keyboard('{Enter}');
  const back = screen.getByRole('button', {name: 'Back to history'});
  await expect.element(back).toBeVisible();
  marker.versionId = undefined;
  await back.click();
  await expect.element(first).toHaveFocus();
  await expect.element(first).toHaveAccessibleName(new RegExp(MARKER_LABEL));
  await expect.element(current).not.toHaveAccessibleName(new RegExp(MARKER_LABEL));
  await screen.getByRole('button', {name: 'Close panel', exact: true}).click();
  await screen.getByRole('button', {name: 'History', exact: true}).click();
  await expect.element(current).toHaveAccessibleName(`Current draft ${MARKER_LABEL}`);
  await expect.element(first).not.toHaveAccessibleName(new RegExp(MARKER_LABEL));
  await userEvent.hover(current);
  await expect.element(page.getByRole('tooltip', {includeHidden: true})).toHaveTextContent(TOOLTIP_NOTE);
});

test('the icon-only History trigger names its tooltip, opens by keyboard and stays active until closed', async () => {
  const {screen} = await openHistory(0);
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  await expect.element(trigger).toHaveAttribute('aria-pressed', 'false');
  expect(trigger.element().textContent).toBe('');
  const dependencies = screen.getByRole('button', {name: 'Dependencies', exact: true});
  expect(trigger.element().getBoundingClientRect().width).toBe(
    dependencies.element().getBoundingClientRect().width
  );
  await userEvent.unhover(trigger);
  await userEvent.hover(trigger);
  await expect.element(page.getByRole('tooltip', {includeHidden: true})).toHaveTextContent('History');
  await userEvent.keyboard('{Enter}');
  await expect.element(screen.getByRole('heading', {name: 'History', exact: true})).toHaveFocus();
  await expect.element(trigger).toHaveAttribute('aria-pressed', 'true');
  expect((await axe.run(screen.container)).violations).toEqual([]);
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  await expect.element(trigger).toHaveAttribute('aria-pressed', 'false');
});

test('keyboard previews inert source, returns to the row, restores and recovers the previous draft', async () => {
  const {screen, fixture} = await openHistory(3);
  const original = (await fixture.store.readSaved(fixture.id))!.savedText;
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  const rows = screen.getByRole('button', {name: /^Version,/});
  await expect.element(trigger).toHaveAttribute('aria-pressed', 'true');
  await expect
    .element(screen.getByRole('button', {name: 'Current draft'}))
    .toHaveAttribute('aria-current', 'true');
  rows.first().element().focus();
  await userEvent.keyboard('{Enter}');
  const preview = screen.getByRole('region', {name: 'Version preview'});
  await expect
    .element(preview.getByRole('heading', {name: 'Sampling, step 3'}), {timeout: WAIT_MS})
    .toBeVisible();
  const back = screen.getByRole('button', {name: 'Back to history'});
  await expect.element(back).toHaveFocus();
  expect(back.element().matches(':focus-visible')).toBe(true);
  expect(getComputedStyle(back.element()).outlineStyle).toBe('solid');
  expect(preview.element().querySelector('iframe, textarea, [contenteditable="true"]')).toBeNull();
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(original);
  await screen.getByRole('button', {name: 'Back to history'}).click();
  await expect.element(rows.first()).toHaveFocus();
  await expect.element(rows.first()).not.toHaveAttribute('aria-pressed');
  await userEvent.keyboard('{Enter}');
  await expect.element(preview).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(rows.first()).toHaveFocus();
  await userEvent.keyboard('{Tab}');
  expect(document.querySelector('[data-history-version][data-selected]')).toBeNull();
  rows.first().element().focus();
  await userEvent.keyboard(' ');
  await expect.element(screen.getByRole('button', {name: 'Restore this version'})).toBeEnabled();
  await screen.getByRole('button', {name: 'Restore this version'}).click();
  await expect.element(rows.first()).toHaveFocus();
  await expect.element(rows.first()).not.toMatchTextContent(/Restored|·/);
  await expect.element(rows.first()).not.toHaveAccessibleName(/Restored/i);
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toContain('Sampling, step 3');
  const history = await readVersionValue(fixture.store.versions!.list(fixture.id));
  expect(await readVersionValue(fixture.store.versions!.read(fixture.id, history.at(-2)!.id))).toBe(original);
  await rows.nth(1).click();
  await expect.element(preview.getByRole('heading', {name: 'Sampling, explained'})).toBeVisible();
  await expect.element(back).toHaveFocus();
  expect(back.element().matches(':focus-visible')).toBe(false);
  expect(getComputedStyle(back.element()).outlineStyle).toBe('none');
  await screen.getByRole('button', {name: 'Restore this version'}).click();
  await vi.waitFor(async () => expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(original));
  await expect.element(screen.getByRole('button', {name: 'Current draft'})).toBeVisible();
  await expect.element(rows.first()).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
});

for (const count of [0, 3, HISTORY_CAPACITY]) {
  test(`${count} versions keep the region, rows and footer fixed through arrivals, loading, preview and restore`, async () => {
    const {screen, fixture} = await openHistory(count);
    expect(screen.getByRole('button', {name: /^Version,/}).elements()).toHaveLength(count);
    const geometry = readGeometry();
    const saved = (await fixture.store.readSaved(fixture.id))!;
    await fixture.store.versions!.capture(fixture.id, `${saved.savedText}\n`, saved.version, {
      reason: 'other-writer'
    });
    expect(readGeometry()).toEqual(geometry);
    if (count === 0) {
      await expect.element(screen.getByRole('button', {name: 'Current draft'})).toBeVisible();
      return;
    }
    const pending = createDeferred<void>();
    const read = fixture.store.versions!.read;
    const spy = vi.spyOn(fixture.store.versions!, 'read').mockImplementation(async (...args) => {
      await pending.promise;
      return read(...args);
    });
    const rowHeights = Array.from(
      document.querySelectorAll('[data-history-version]'),
      row => row.getBoundingClientRect().height
    );
    await screen
      .getByRole('button', {name: /^Version,/})
      .first()
      .click();
    expect(readGeometry()).toEqual(geometry);
    pending.resolve();
    await expect
      .element(screen.getByRole('button', {name: 'Restore this version'}), {timeout: WAIT_MS})
      .toBeEnabled();
    expect(readGeometry()).toEqual(geometry);
    await screen.getByRole('button', {name: 'Back to history'}).click();
    expect(readGeometry()).toEqual(geometry);
    expect(
      Array.from(
        document.querySelectorAll('[data-history-version]'),
        row => row.getBoundingClientRect().height
      )
    ).toEqual(rowHeights);
    spy.mockRestore();
    await screen
      .getByRole('button', {name: /^Version,/})
      .first()
      .click();
    await expect.element(screen.getByRole('button', {name: 'Restore this version'})).toBeEnabled();
    const restoring = createDeferred<void>();
    const revert = fixture.store.versions!.revert;
    const restore = vi.spyOn(fixture.store.versions!, 'revert').mockImplementation(async (...args) => {
      await restoring.promise;
      return revert(...args);
    });
    onTestFinished(() => {
      restoring.resolve();
      restore.mockRestore();
    });
    const button = screen.getByRole('button', {name: 'Restore this version'}).element();
    const buttonBox = button.getBoundingClientRect().toJSON();
    await screen.getByRole('button', {name: 'Restore this version'}).click();
    await expect.element(button).toHaveAttribute('aria-busy', 'true');
    await expect.element(button).toHaveAttribute('aria-disabled', 'true');
    await expect.element(screen.getByText('Restore this version', {exact: true})).toBeVisible();
    expect(button.getBoundingClientRect().toJSON()).toEqual(buttonBox);
    expect(readGeometry()).toEqual(geometry);
    restoring.resolve();
    await expect.element(screen.getByRole('button', {name: /^Version,/}).first()).toBeVisible();
    expect(readGeometry()).toEqual(geometry);
    expect(
      Array.from(
        document.querySelectorAll('[data-history-version]'),
        row => row.getBoundingClientRect().height
      ).every(height => height === rowHeights[0])
    ).toBe(true);
  });
}

test.each(['cached', 'pending'] as const)(
  'a history wipe revokes a %s preview and discards late source',
  async phase => {
    const {screen, fixture, client} = await openHistory(3);
    const versions = fixture.store.versions!;
    const row = screen.getByRole('button', {name: /^Version,/}).first();
    const versionId = row.element().getAttribute('data-history-version')!;
    const answer = await versions.read(fixture.id, versionId);
    const late = createDeferred<NotebookVersionAnswer<string | undefined>>();
    if (phase === 'pending') {
      const read = vi.spyOn(versions, 'read').mockReturnValue(late.promise);
      onTestFinished(() => read.mockRestore());
    }
    await row.click();
    const preview = screen.getByRole('region', {name: 'Version preview'});
    if (phase === 'cached') {
      await expect.element(preview.getByRole('heading', {name: 'Sampling, step 3'})).toBeVisible();
    } else {
      await expect.element(preview).toBeVisible();
    }
    const geometry = readGeometry();
    await versions.clear!(fixture.id);
    await expect.element(screen.getByRole('alert')).toBeVisible();
    await expect.element(preview).not.toBeInTheDocument();
    await expect.element(screen.getByRole('button', {name: 'Restore this version'})).not.toBeInTheDocument();
    late.resolve(answer);
    const paint = createDeferred<void>();
    requestAnimationFrame(() => paint.resolve());
    await paint.promise;
    await vi.waitFor(() => {
      expect(
        client
          .getQueriesData({queryKey: ['history-source', fixture.id]})
          .every(([, data]) => data === undefined)
      ).toBe(true);
    });
    expect(readGeometry()).toEqual(geometry);
  }
);

test('unavailable source and a refused restore keep the draft safe and the panel fixed', async () => {
  const {screen, fixture} = await openHistory(3);
  const original = (await fixture.store.readSaved(fixture.id))!.savedText;
  const geometry = readGeometry();
  const read = vi
    .spyOn(fixture.store.versions!, 'read')
    .mockResolvedValueOnce({kind: 'ok', value: undefined});
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  await screen
    .getByRole('button', {name: /^Version,/})
    .first()
    .click();
  const preview = screen.getByRole('region', {name: 'Version preview'});
  await expect.element(preview.getByRole('alert')).toBeVisible();
  expect(readGeometry()).toEqual(geometry);
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(original);
  await screen.getByRole('button', {name: 'Back to history'}).click();
  read.mockRestore();
  vi.spyOn(fixture.store.versions!, 'revert').mockResolvedValueOnce({
    kind: 'refused',
    message: 'Storage is full.'
  });
  await screen
    .getByRole('button', {name: /^Version,/})
    .first()
    .click();
  await expect.element(preview.getByRole('heading', {name: 'Sampling, step 3'})).toBeVisible();
  await screen.getByRole('button', {name: 'Restore this version'}).click();
  await expect.element(screen.getByRole('alert')).toBeVisible();
  expect(readGeometry()).toEqual(geometry);
  expect((await fixture.store.readSaved(fixture.id))!.savedText).toBe(original);
});

test('a 320 px sheet truncates long titles and cell names while source scrolls inside its own box', async () => {
  const {screen, fixture} = await openHistory(3);
  const read = fixture.store.versions!.read;
  const spy = vi.spyOn(fixture.store.versions!, 'read').mockImplementation(async (...args) => {
    const answer = await read(...args);
    if (answer.kind !== 'ok' || answer.value === undefined) {
      return answer;
    }
    const notebook = readNotebookFile(answer.value).notebook!;
    return {
      kind: 'ok',
      value: writeNotebookFile({
        ...notebook,
        title: 'A title that needs more than one narrow sheet '.repeat(4),
        cells: notebook.cells.map(cell => ({...cell, name: 'long-cell-name-'.repeat(12)}))
      })
    };
  });
  onTestFinished(() => spy.mockRestore());
  await resizeViewport(320);
  await screen
    .getByRole('button', {name: /^Version,/})
    .first()
    .click();
  const preview = screen.getByRole('region', {name: 'Version preview'});
  await expect.element(preview.getByRole('heading', {level: 3})).toBeVisible();
  const title = preview.getByRole('heading', {level: 3}).element();
  const cell = preview.getByRole('heading', {level: 4}).element();
  const code = preview.getByRole('group', {name: 'TypeScript source'}).element();
  for (const heading of [title, cell]) {
    expect(heading.scrollWidth).toBeGreaterThan(heading.clientWidth);
    expect(getComputedStyle(heading).textOverflow).toBe('ellipsis');
  }
  expect(code.scrollWidth).toBeGreaterThan(code.clientWidth);
  code.scrollLeft = code.scrollWidth;
  expect(code.scrollLeft).toBeGreaterThan(0);
  expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
  const footer = document.querySelector('[data-history-footer]')!;
  const footerBox = footer.getBoundingClientRect();
  for (const button of footer.querySelectorAll('button')) {
    const box = button.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(footerBox.left);
    expect(box.right).toBeLessThanOrEqual(footerBox.right);
  }
});

/*
 * Helpers.
 */

function HistoryMarker({draft, versionId}: HistoryVersionSlotProps) {
  return draft.store.versions !== undefined &&
    (versionId === undefined || versionId === MARKED_VERSION_ID) ? (
    <HistoryMarkerContents label={TOOLTIP_NOTE} />
  ) : undefined;
}

function HistoryStatus({versionId}: HistoryVersionSlotProps) {
  return versionId === undefined || versionId === MARKED_VERSION_ID ? (
    <StatusDot tone="accent" label={MARKER_LABEL} />
  ) : undefined;
}

async function openHistory(count: number, slots?: DraftSlots) {
  await resizeViewport(1700);
  const fixture = await (count === HISTORY_CAPACITY
    ? createHistoryCapacityDraft()
    : createHistoryDraft(count));
  onTestFinished(async () => {
    await fixture.store.remove(fixture.id);
  });
  const client = new QueryClient();
  onTestFinished(() => client.clear());
  const screen = await render(
    <StrictMode>
      <AppProvider host={slots === undefined ? fixture.host : {...fixture.host, slots}} queryClient={client}>
        <AppShell currentId={fixture.id}>
          <DraftPage id={fixture.id} />
        </AppShell>
      </AppProvider>
    </StrictMode>
  );
  const trigger = screen.getByRole('button', {name: 'History', exact: true});
  await expect.element(trigger, {timeout: WAIT_MS}).toBeEnabled();
  await trigger.click();
  await expect.element(page.getByRole('heading', {name: 'History', exact: true})).toHaveFocus();
  return {screen, fixture, client};
}

function readGeometry() {
  return ['[data-page-bar]', '[data-panel-header]', '[data-history-region]', '[data-history-footer]'].map(
    selector => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return {x: box.x, y: box.y, width: box.width, height: box.height};
    }
  );
}
