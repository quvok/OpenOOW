import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export default function TrainingDialog({ title, children, onClose }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current!;
    const opener = document.activeElement;
    dialog.showModal();
    closeRef.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      className="training-dialog"
      ref={dialogRef}
      aria-labelledby="training-dialog-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <div className="training-dialog-heading">
        <h2 id="training-dialog-title">{title}</h2>
        <button type="button" className="secondary" ref={closeRef} onClick={onClose} aria-label="Закрыть">
          <X size={19} aria-hidden="true"/>
        </button>
      </div>
      {children}
    </dialog>
  );
}
