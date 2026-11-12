import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {Button, chooseTheme, Dialog, downloadGlyph, playGlyph} from '@typerionlabs/ui';
import {useState} from 'react';
import type {ReactNode} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import type {PageAction, PageFrameProps} from '#/types/chrome.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const THEME_STORAGE_KEY = 'typerion:theme';

/** The page's column, its edge padding, and the room above it on a wide window and on a phone. */
const COLUMN_PX = 1200;
const EDGE_PX = 16;
const TOP_PX = 32;
const PHONE_TOP_PX = 20;
const PHONE = {width: 320, height: 700};
const WIDE = {width: 1920, height: 900};

/*
 * Tests.
 */
test('a page keeps its column centered on a wide window, with more room above it than on a phone', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(WIDE.width, WIDE.height);
  const wide = await render(<Frame width={WIDE.width} heading={<h1>Tide tables</h1>} />);

  expect(readOffset(wide.container, 'h1')).toEqual({
    left: (WIDE.width - COLUMN_PX) / 2 + EDGE_PX,
    top: TOP_PX
  });
  await wide.unmount();

  await page.viewport(PHONE.width, PHONE.height);
  const phone = await render(<Frame width={PHONE.width} heading={<h1>Tide tables</h1>} />);

  expect(readOffset(phone.container, 'h1')).toEqual({left: EDGE_PX, top: PHONE_TOP_PX});
});

test('a standalone page renders its title menu in place of the wordmark', async () => {
  const screen = await render(<Frame width={1000} titleMenu={<button>Notebook menu</button>} />);

  await expect.element(screen.getByRole('button', {name: 'Notebook menu'})).toBeInTheDocument();
  await expect.element(screen.getByRole('link', {name: 'Typerion'})).not.toBeInTheDocument();
});

test('actions fold by the bar width and keep their order, state and callbacks', async () => {
  const previousTheme = localStorage.getItem(THEME_STORAGE_KEY);
  onTestFinished(() => {
    if (previousTheme === null) {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, previousTheme);
    }
    window.dispatchEvent(new StorageEvent('storage', {key: THEME_STORAGE_KEY}));
  });
  chooseTheme('light');
  const onDownload = vi.fn(() => {
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('More actions');
  });
  const onRun = vi.fn();
  const onPublish = vi.fn();
  const actions: readonly PageAction[] = [
    {id: 'download', label: 'Download', glyph: downloadGlyph, onAction: onDownload},
    {id: 'run', label: 'Run all', glyph: playGlyph, shape: 'icon', isDisabled: true, onAction: onRun}
  ];
  const primary: PageAction = {id: 'publish', label: 'Publish', isPending: true, onAction: onPublish};
  const screen = await render(<Frame width={800} actions={actions} primary={primary} />);
  await expect.element(screen.getByRole('button', {name: 'Download', exact: true})).toBeVisible();
  await expect
    .element(screen.getByRole('button', {name: 'More actions', includeHidden: true}))
    .not.toBeVisible();

  await screen.rerender(<Frame width={420} actions={actions} primary={primary} />);
  await expect.element(screen.getByRole('button', {name: 'Download', includeHidden: true})).not.toBeVisible();
  const trigger = screen.getByRole('button', {name: 'More actions'});
  await trigger.click();
  const menu = screen.getByRole('menu');
  expect([...menu.element().querySelectorAll('[role="menuitem"]')].map(item => item.textContent)).toEqual([
    'Download',
    'Run all',
    'Publish',
    'Dark mode'
  ]);
  await expect
    .element(screen.getByRole('menuitem', {name: 'Run all'}))
    .toHaveAttribute('aria-disabled', 'true');
  await expect
    .element(screen.getByRole('menuitem', {name: 'Publish'}))
    .toHaveAttribute('aria-disabled', 'true');
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Download', exact: true}).click();
  await vi.waitFor(() => expect(onDownload).toHaveBeenCalledOnce());
  expect(onRun).not.toHaveBeenCalled();
  expect(onPublish).not.toHaveBeenCalled();

  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Dark mode'}).click();
  await expect.poll(() => document.documentElement.classList.contains('dark')).toBe(true);
});

test('a lone theme toggle stays in a narrow bar without a menu', async () => {
  const screen = await render(<Frame width={240} />);
  await expect.element(screen.getByRole('button', {name: /mode/})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'More actions'})).not.toBeInTheDocument();
});

test('five controls fold sooner than a shorter action bar', async () => {
  const actions: readonly PageAction[] = ['Download', 'Run all', 'Share', 'Publish'].map(label => ({
    id: label,
    label,
    onAction: vi.fn()
  }));
  const screen = await render(<Frame width={560} actions={actions.slice(0, 2)} />);
  await expect.element(screen.getByRole('button', {name: 'Download'})).toBeVisible();
  await screen.rerender(<Frame width={560} actions={actions} />);
  await expect.element(screen.getByRole('button', {name: 'More actions'})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Download', includeHidden: true})).not.toBeVisible();
});

test('a folded action opens a real dialog after the menu closes and returns focus to its trigger', async () => {
  const screen = await render(<DialogFrame />);
  const trigger = screen.getByRole('button', {name: 'More actions'});
  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Publish'}).click();
  await expect.element(screen.getByRole('dialog', {name: 'Publish notebook'})).toBeVisible();
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await screen.getByRole('button', {name: 'Close', exact: true}).click();
  await expect.element(trigger).toHaveFocus();
});

test('retiring a page cancels the menu operation waiting for focus restoration', async () => {
  const onAction = vi.fn();
  const actions: readonly PageAction[] = [{id: 'publish', label: 'Publish', onAction}];
  const screen = await render(<Frame width={420} actions={actions} title="First notebook" />);
  await screen.getByRole('button', {name: 'More actions'}).click();
  holdMenuAction(screen.getByRole('menuitem', {name: 'Publish'}).element());
  await screen.rerender(<p>Next notebook</p>);
  vi.runAllTimers();
  expect(onAction).not.toHaveBeenCalled();
});

test('a folded action survives a same-page callback replacement while focus returns', async () => {
  const original = vi.fn();
  const current = vi.fn();
  const screen = await render(
    <Frame width={420} actions={[{id: 'publish', label: 'Publish', onAction: original}]} />
  );
  await screen.getByRole('button', {name: 'More actions'}).click();
  holdMenuAction(screen.getByRole('menuitem', {name: 'Publish'}).element());
  await screen.rerender(
    <Frame width={420} actions={[{id: 'publish', label: 'Publish', onAction: current}]} />
  );
  vi.runAllTimers();
  expect(original).not.toHaveBeenCalled();
  expect(current).toHaveBeenCalledExactlyOnceWith();
});

test('a route change cancels a folded operation even when its callback stays the same', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const onAction = vi.fn();
  const actions: readonly PageAction[] = [{id: 'publish', label: 'Publish', onAction}];
  const screen = await render(
    <Frame host={host} width={420} actions={actions} heading={<h1>First page</h1>} />
  );
  await screen.getByRole('button', {name: 'More actions'}).click();
  holdMenuAction(screen.getByRole('menuitem', {name: 'Publish'}).element());
  host.navigate('/next');
  await screen.rerender(<Frame host={host} width={420} actions={actions} heading={<h1>Next page</h1>} />);
  await expect.element(screen.getByRole('heading', {name: 'Next page'})).toBeVisible();
  vi.runAllTimers();
  expect(onAction).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

/** @sideEffect Holds the native menu operation until the test releases its focus-restoration frames. */
function holdMenuAction(element: Element): void {
  vi.useFakeTimers({toFake: ['requestAnimationFrame', 'cancelAnimationFrame']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  element.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true}));
}

function Frame({
  width,
  host,
  title = 'Notebook',
  children = 'Notebook content',
  ...props
}: Partial<PageFrameProps> & {width: number; host?: EditorHost}) {
  return (
    <TestProvider host={host}>
      <div style={{width}}>
        <PageFrame {...props} title={title}>
          {children}
        </PageFrame>
      </div>
    </TestProvider>
  );
}

function DialogFrame() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Frame width={420} primary={{id: 'publish', label: 'Publish', onAction: () => setIsOpen(true)}}>
      <Dialog
        title="Publish notebook"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        actions={<Button slot="close">Close</Button>}
      >
        Ready to publish.
      </Dialog>
    </Frame>
  );
}

function TestProvider({children, host: suppliedHost}: {children: ReactNode; host: EditorHost | undefined}) {
  const [host] = useState(
    () => suppliedHost ?? createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'})
  );
  const [queryClient] = useState(() => new QueryClient());
  return (
    <AppProvider host={host} queryClient={queryClient}>
      {children}
    </AppProvider>
  );
}

/** Where `selector` sits in the frame: from the frame's left edge, and below its bar. */
function readOffset(container: HTMLElement, selector: string): {left: number; top: number} {
  const target = container.querySelector(selector);
  const bar = container.querySelector('[data-page-bar]');
  if (target === null || bar === null) {
    throw new Error(`The frame drew no ${selector} or no bar.`);
  }
  const frame = bar.parentElement?.getBoundingClientRect();
  if (frame === undefined) {
    throw new Error('The bar sits in no frame.');
  }
  const box = target.getBoundingClientRect();
  return {
    left: Math.round(box.left - frame.left),
    top: Math.round(box.top - bar.getBoundingClientRect().bottom)
  };
}
