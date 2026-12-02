import {useEffect, useLayoutEffect, useRef} from 'react';
import type {ReactNode, RefObject} from 'react';
import {Dialog as AriaDialog, Heading, Modal, ModalOverlay} from 'react-aria-components';

import {Button} from '#/Button.tsx';
import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {handleOverlayFocus} from '#/overlayFocus.ts';
import {dialog} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type DialogProps = {
  title: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Releases a conditional dialog after React Aria removes its exit surface. */
  onExited?: () => void;
  /** A wider frame for a sidebar and its section. */
  size?: 'standard' | 'sections';
  /** Why the last action failed, said above the buttons. */
  problem?: string;
  /** While busy, as while saving, neither Escape nor a press outside closes it. */
  isBusy?: boolean;
  /** The buttons along its foot. A `Button` with `slot="close"` closes it. */
  actions?: ReactNode;
  children: ReactNode;
};

/**
 * `children` says what the action does and what it can't undo. Its buttons are a cancel, which closes
 * it, and the action, which only `onAction` closes, so a failure can stay to say why. While `isBusy`,
 * the action shows it's pending and keeps the focus, and the cancel is unavailable.
 */
export type AlertDialogProps = Omit<DialogProps, 'actions'> & {
  cancelLabel: string;
  actionLabel: string;
  onAction: () => void;
  /** `danger` for an action that destroys, such as a delete. */
  tone?: 'default' | 'danger';
};

/*
 * Components.
 */

/**
 * A dialog over the dimmed page, such as the settings. Focus moves into it and back to what opened it
 * once it closes, and the page behind is out of reach. Escape or a press outside closes it.
 */
export function Dialog({actions, children, ...frame}: DialogProps) {
  return (
    <DialogFrame {...frame} actions={actions} role="dialog">
      {children}
    </DialogFrame>
  );
}

/** A dialog that asks before an action, such as deleting a notebook. */
export function AlertDialog({
  cancelLabel,
  actionLabel,
  onAction,
  tone,
  children,
  ...frame
}: AlertDialogProps) {
  return (
    <DialogFrame
      {...frame}
      role="alertdialog"
      actions={
        <>
          <Button slot="close" autoFocus isDisabled={frame.isBusy}>
            {cancelLabel}
          </Button>
          <Button tone={tone} isPending={frame.isBusy} onPress={onAction}>
            {actionLabel}
          </Button>
        </>
      }
    >
      <p>{children}</p>
    </DialogFrame>
  );
}

function DialogFrame({
  title,
  isOpen,
  onOpenChange,
  onExited,
  size,
  isBusy = false,
  role,
  actions,
  problem,
  children
}: DialogProps & {role: 'dialog' | 'alertdialog'}) {
  const lifecycle = useRef({isOpen, onExited});
  useLayoutEffect(() => {
    lifecycle.current = {isOpen, onExited};
  }, [isOpen, onExited]);
  const classes = dialog({size});
  return (
    <ModalOverlay
      className={classes.overlay}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={!isBusy}
      isKeyboardDismissDisabled={isBusy}
    >
      <Modal className={classes.modal} inert={!isOpen}>
        <AriaDialog
          className={classes.dialog}
          role={role}
          render={props => <section {...props} onFocusCapture={handleOverlayFocus} />}
        >
          <div className={classes.header}>
            <Heading slot="title" className={classes.heading}>
              {title}
            </Heading>
            <IconButton
              glyph={closeGlyph}
              label="Close dialog"
              variant="quiet"
              slot="close"
              isDisabled={isBusy}
            />
          </div>
          <div className={classes.body} tabIndex={0}>
            {children}
            {problem !== undefined && <Problem problem={problem} />}
          </div>
          {actions !== undefined && <div className={classes.actions}>{actions}</div>}
          {onExited !== undefined && <DialogExitObserver lifecycle={lifecycle} />}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}

function DialogExitObserver({
  lifecycle
}: {
  lifecycle: RefObject<{isOpen: boolean; onExited: (() => void) | undefined}>;
}) {
  useEffect(
    () => () => {
      const {isOpen, onExited} = lifecycle.current;
      if (!isOpen) {
        onExited?.();
      }
    },
    [lifecycle]
  );
  return undefined;
}

function Problem({problem}: {problem: string}) {
  return (
    <p className={dialog().problem} role="alert">
      {problem}
    </p>
  );
}
