import React, { useId, useLayoutEffect, useRef } from 'react';

export default function NumPlateMessageDialog({
  message, onClose, title = '안내', onConfirm, onCancel,
  cancellable = false, confirmLabel = '확인', cancelLabel = '취소',
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const messageId = useId();
  const open = Boolean(message);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  if (!open) return null;

  const close = () => {
    dialogRef.current.close();
    onClose();
  };

  const cancel = () => {
    close();
    onCancel?.();
  };

  return (
    <dialog
      ref={dialogRef}
      className="numplate-message-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={messageId}
      closedby={cancellable ? undefined : 'none'}
      onCancel={(event) => {
        event.preventDefault();
        if (cancellable) cancel();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      <p id={messageId}>{message}</p>
      <div className="numplate-message-dialog-actions">
        {cancellable && <button type="button" className="numplate-secondary-button" onClick={cancel}>{cancelLabel}</button>}
        <button type="button" className="numplate-primary-button" onClick={() => { close(); onConfirm?.(); }}>{confirmLabel}</button>
      </div>
    </dialog>
  );
}
