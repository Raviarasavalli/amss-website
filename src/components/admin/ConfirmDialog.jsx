import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

function ConfirmDialog({
  open,
  title = 'Confirm Action',
  message = 'Are you sure you want to continue?',
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const cancelBtnRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    cancelBtnRef.current?.focus();
    const handleKey = (e) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="admin-modal-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
      onClick={() => !busy && onCancel()}
    >
      <div
        className="admin-modal admin-modal--sm"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="admin-modal__header">
          <h2 id="confirm-dialog-title" className="admin-modal__title">
            {title}
          </h2>
          <button
            type="button"
            className="admin-icon-btn"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close dialog"
          >
            <X size={18} />
          </button>
        </div>
        <div className="admin-modal__body">
          <p id="confirm-dialog-desc" style={{ margin: 0, lineHeight: 1.55 }}>
            {message}
          </p>
        </div>
        <div className="admin-modal__footer">
          <button
            ref={cancelBtnRef}
            type="button"
            className="admin-btn admin-btn--secondary"
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--danger"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmDialog;
