"use client";

import { useEffect, useRef, useState } from "react";
import { FiX } from "react-icons/fi";

export default function AdminModal({ open, title, description, dirty = false, showCancel = true, onClose, children }: {
  open: boolean;
  title: string;
  description?: string;
  dirty?: boolean;
  showCancel?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    dialog.querySelector<HTMLElement>("input, textarea, select, button")?.focus();
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
      setConfirmDiscard(false);
    };
  }, [open]);

  function requestClose() {
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  return <dialog
    ref={dialogRef}
    aria-labelledby="admin-modal-title"
    aria-describedby={description ? "admin-modal-description" : undefined}
    onCancel={(event) => { event.preventDefault(); requestClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) requestClose(); }}
    className="relative m-auto max-h-[min(92dvh,900px)] w-[min(96vw,760px)] overflow-hidden rounded-3xl border border-pale-blush bg-surface p-0 text-dark-text shadow-2xl backdrop:bg-deep-berry/60 backdrop:backdrop-blur-sm"
  >
    <div className="flex items-start justify-between gap-4 border-b border-soft-border px-5 py-4 sm:px-7">
      <div><h2 id="admin-modal-title" className="font-display text-3xl font-semibold text-deep-berry">{title}</h2>{description && <p id="admin-modal-description" className="mt-1 text-sm text-dark-text/70">{description}</p>}</div>
      <button type="button" onClick={requestClose} aria-label="Close dialog" className="grid size-10 shrink-0 place-items-center rounded-full border border-soft-border text-deep-berry transition-colors hover:bg-pale-blush"><FiX aria-hidden="true"/></button>
    </div>
    <div className="max-h-[calc(min(92dvh,900px)-140px)] overflow-y-auto p-5 sm:p-7">{children}</div>
    {showCancel && <div className="flex justify-end border-t border-soft-border px-5 py-4 sm:px-7"><button type="button" onClick={requestClose} className="min-h-11 rounded-xl border border-soft-border bg-surface px-5 text-sm font-medium text-deep-berry hover:bg-pale-blush">Cancel</button></div>}
    {confirmDiscard && <div className="absolute inset-0 z-10 grid place-items-center bg-deep-berry/45 p-4" role="presentation">
      <section role="alertdialog" aria-modal="true" aria-labelledby="discard-title" className="w-full max-w-sm rounded-2xl border border-pale-blush bg-surface p-5 shadow-xl">
        <h3 id="discard-title" className="font-semibold text-deep-berry">Discard unsaved changes?</h3>
        <p className="mt-2 text-sm text-dark-text/70">Your edits will be lost if you close this dialog.</p>
        <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setConfirmDiscard(false)} className="min-h-10 rounded-xl border border-soft-border px-4 text-sm">Keep editing</button><button type="button" onClick={onClose} className="min-h-10 rounded-xl bg-deep-berry px-4 text-sm font-semibold text-white">Discard changes</button></div>
      </section>
    </div>}
  </dialog>;
}
