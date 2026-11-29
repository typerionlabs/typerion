import {NoticeFrame} from '#/Notice.tsx';
import type {NoticeContentProps} from '#/Notice.tsx';

/*
 * Types.
 */

export type StatusNoticeProps = NoticeContentProps;

/*
 * Components.
 */

/** Page news announced politely without taking focus. */
export function StatusNotice({children, actions}: StatusNoticeProps) {
  return (
    <NoticeFrame role="status" actions={actions}>
      {children}
    </NoticeFrame>
  );
}
