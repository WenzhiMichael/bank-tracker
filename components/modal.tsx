"use client";
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
export default function Modal({
  children,
  onClose,
  title,
}: {
  children: React.ReactNode;
  onClose: () => void;
  title: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={onClose} aria-label={title}>
      <button className="icon-button close" aria-label="关闭" onClick={onClose}>
        <X size={20} />
      </button>
      {children}
    </dialog>
  );
}
