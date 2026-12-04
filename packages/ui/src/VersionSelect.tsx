import {useEffect, useRef} from 'react';
import type {Ref} from 'react';
import {Menu as AriaMenu, Popover as AriaPopover} from 'react-aria-components';

import {Button} from '#/Button.tsx';
import {chevronDownGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {MenuItem, MenuTrigger} from '#/Menu.tsx';
import {Spinner} from '#/Spinner.tsx';
import {POPOVER_EDGE_PX} from '#/theme/popoverEdge.ts';
import {cx} from '#styled-system/css/index.js';
import {menu, versionSelect} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type VersionSelectProps = {
  label: string;
  value: string;
  versions: readonly string[] | undefined;
  error: string | undefined;
  isOpen: boolean;
  isPending?: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onChange: (value: string) => void;
  onIntent: (intent: 'hover' | 'press') => void;
  descriptionId: string;
  ref?: Ref<HTMLButtonElement>;
};

/*
 * Constants.
 */

const VERSION_HOVER_DWELL_MS = 200;

/*
 * Components.
 */

/** An intent-loaded menu whose current pin stays in place while the other versions arrive. */
export function VersionSelect({
  label,
  value,
  versions,
  error,
  isOpen,
  isPending = false,
  onOpenChange,
  onChange,
  onIntent,
  descriptionId,
  ref
}: VersionSelectProps) {
  const classes = versionSelect();
  const rows = menu();
  const menuRef = useRef<HTMLDivElement>(null);
  const {cancelHover, ...hoverProps} = useVersionHover(versions, onIntent);
  const isLoading = versions === undefined && error === undefined;
  const choose = (key: string | number): void => {
    if (key === 'retry') {
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
      onIntent('press');
      return;
    }
    onChange(String(key));
  };
  return (
    <MenuTrigger
      isOpen={isOpen}
      onOpenChange={next => {
        cancelHover();
        if (next) {
          onIntent('press');
        }
        onOpenChange(next);
      }}
    >
      <Button
        ref={ref}
        size="sm"
        className={classes.trigger}
        aria-label={label}
        aria-describedby={descriptionId}
        isPending={isPending}
        {...hoverProps}
      >
        {value}
        <Icon glyph={chevronDownGlyph} size="text" />
      </Button>
      <AriaPopover
        placement="bottom end"
        containerPadding={POPOVER_EDGE_PX}
        className={cx(rows.popover, classes.popover)}
      >
        <AriaMenu
          ref={menuRef}
          aria-busy={isLoading || undefined}
          aria-label={label}
          className={cx(rows.list, classes.list)}
          data-loading={isLoading || error !== undefined || undefined}
          autoFocus="first"
          onAction={choose}
        >
          <MenuItem key={value} id={value}>{`${value}, pinned`}</MenuItem>
          {(versions ?? [])
            .filter(version => version !== value)
            .map(version => (
              <MenuItem key={version} id={version}>
                {version}
              </MenuItem>
            ))}
          {error !== undefined && (
            <MenuItem id="retry" shouldCloseOnSelect={false}>
              Retry
            </MenuItem>
          )}
        </AriaMenu>
        <VersionMenuStatus className={classes.status} isLoading={isLoading} error={error} />
      </AriaPopover>
    </MenuTrigger>
  );
}

function VersionMenuStatus({
  className,
  isLoading,
  error
}: {
  readonly className: string;
  readonly isLoading: boolean;
  readonly error: string | undefined;
}) {
  if (isLoading) {
    return (
      <div className={className} role="status" aria-label="Loading…">
        <Spinner />
      </div>
    );
  }
  if (error === undefined) {
    return null;
  }
  return (
    <div className={className}>
      <p role="alert">{error}</p>
    </div>
  );
}

/*
 * Hooks.
 */

function useVersionHover(versions: VersionSelectProps['versions'], onIntent: VersionSelectProps['onIntent']) {
  const hoverTimer = useRef<number | undefined>(undefined);
  const cancelHover = (): void => clearTimeout(hoverTimer.current);
  useEffect(() => cancelHover, []);
  return {
    cancelHover,
    onHoverStart: () => {
      if (versions === undefined) {
        hoverTimer.current = window.setTimeout(() => onIntent('hover'), VERSION_HOVER_DWELL_MS);
      }
    },
    onHoverEnd: cancelHover
  };
}
