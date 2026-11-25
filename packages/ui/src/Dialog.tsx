import type {ReactNode} from 'react';
import {Dialog as AriaDialog, Heading, Modal, ModalOverlay} from 'react-aria-components';

import {Button} from '#/Button.tsx';
import {handleOverlayFocus} from '#/overlayFocus.ts';
import {PendingLabel} from '#/Spinner.tsx';
import {dialog} from '#styled-system/recipes/index.js';

/*
 * Types.
 */

export type DialogProps = {
  title: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** A wider frame for a sidebar and its section. */
  size?: 'standard' | 'sections';
  /** Why the last action failed, said above the buttons. */
  problem?: string;
  /** While busy, as while saving, neither Escape nor a press outside closes it. */
  isBusy?: boolean;
  /** The buttons along its foot. A `Button` with `slot="close"` closes it. */
  actions: ReactNode;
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
  children: ReactNode;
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
    <DialogFrame {...frame} role="dialog">
      {children}
      {frame.problem !== undefined && <Problem problem={frame.problem} />}
      <div className={dialog().actions}>{actions}</div>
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
    <DialogFrame {...frame} role="alertdialog">
      <p>{children}</p>
      {frame.problem !== undefined && <Problem problem={frame.problem} />}
      <div className={dialog().actions}>
        <Button slot="close" isDisabled={frame.isBusy}>
          {cancelLabel}
        </Button>
        <Button tone={tone} isPending={frame.isBusy} onPress={onAction}>
          <PendingLabel isPending={frame.isBusy === true} placement="trailing">
            {actionLabel}
          </PendingLabel>
        </Button>
      </div>
    </DialogFrame>
  );
}

function DialogFrame({
  title,
  isOpen,
  onOpenChange,
  size,
  isBusy = false,
  role,
  children
}: Omit<DialogProps, 'actions'> & {role: 'dialog' | 'alertdialog'}) {
  const classes = dialog({size});
  return (
    <ModalOverlay
      className={classes.overlay}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={!isBusy}
      isKeyboardDismissDisabled={isBusy}
    >
      <Modal className={classes.modal}>
        <AriaDialog
          className={classes.dialog}
          role={role}
          render={props => <section {...props} onFocusCapture={handleOverlayFocus} />}
        >
          <Heading slot="title" className={classes.heading}>
            {title}
          </Heading>
          {children}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}

function Problem({problem}: {problem: string}) {
  return (
    <p className={dialog().problem} role="alert">
      {problem}
    </p>
  );
}
