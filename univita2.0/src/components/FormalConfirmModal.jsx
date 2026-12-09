import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './FormalConfirmModal.css';

// Native dialog top layer provides modal isolation without browser confirm/alert UI.
export function FormalConfirmModal({ title, message, confirmLabel = 'Confirm', variant = 'default', onResolve }) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog.open) dialog.showModal();
    cancelRef.current?.focus();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  return createPortal(
    <dialog ref={dialogRef} className="uv-confirm-dialog" aria-labelledby="uv-confirm-title" aria-describedby="uv-confirm-message"
      onCancel={e => { e.preventDefault(); onResolve(false); }}
      onKeyDown={e => e.stopPropagation()}>
      <header className="uv-confirm-header"><h2 id="uv-confirm-title">{title}</h2></header>
      <div className="uv-confirm-body" id="uv-confirm-message">{message}</div>
      <footer className="uv-confirm-footer">
        <button type="button" ref={cancelRef} className="uv-confirm-cancel" onClick={() => onResolve(false)}>Cancel</button>
        <button type="button" className={`uv-confirm-action ${variant === 'danger' ? 'uv-confirm-danger' : ''}`} onClick={() => onResolve(true)}>{confirmLabel}</button>
      </footer>
    </dialog>, document.body
  );
}

// Resolves false on cancel, repeated prompts or component unmount.
export function useFormalConfirm() {
  const [options, setOptions] = useState(null);
  const pendingRef = useRef(null);
  const ask = useCallback(options => {
    if (pendingRef.current) return Promise.resolve(false);
    return new Promise(resolve => { pendingRef.current = resolve; setOptions(options); });
  }, []);
  const resolve = useCallback(value => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    setOptions(null);
    pending(value);
  }, []);
  useEffect(() => () => {
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) pending(false);
  }, []);
  return { ask, pendingRef, confirmation: options ? <FormalConfirmModal {...options} onResolve={resolve} /> : null };
}
