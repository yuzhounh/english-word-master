import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useBackHandler } from '../../hooks/useBackHandler';

const openDialogs: HTMLDialogElement[] = [];

export function ModalDialog({ label, onDismiss, className, dismissOnBackdrop = false, children }: {
  label: string;
  onDismiss: () => void;
  className: string;
  dismissOnBackdrop?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    openDialogs.push(dialog);
    return () => {
      const index = openDialogs.lastIndexOf(dialog);
      if (index >= 0) openDialogs.splice(index, 1);
      dialog.close();
    };
  }, []);
  useBackHandler(() => {
    if (openDialogs[openDialogs.length - 1] !== ref.current) return false;
    onDismiss();
    return true;
  }, 100);
  return (
    <dialog ref={ref} className={`app-dialog ${className}`} aria-label={label}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); onDismiss(); }}
      onClick={event => {
        if (!dismissOnBackdrop || event.target !== event.currentTarget || !event.detail) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) onDismiss();
      }}>
      {children}
    </dialog>
  );
}
