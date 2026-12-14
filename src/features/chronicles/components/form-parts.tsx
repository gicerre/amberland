"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";

/** Avvisa prima di lasciare la pagina con testo non salvato. */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      const anchor =
        event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!anchor || anchor.getAttribute("target") === "_blank") return;
      if (window.confirm("Quello che hai scritto non è salvato. Vuoi uscire lo stesso?")) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}

/** Salva e annulla, sempre a vista in fondo al foglio. */
export function FormBar({
  dirty,
  saving,
  disabled = false,
  saveLabel,
  onSave,
  onClose,
}: {
  dirty: boolean;
  saving: boolean;
  disabled?: boolean;
  saveLabel: string;
  onSave: () => void;
  onClose: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  useUnsavedGuard(dirty && !saving);
  return (
    <>
      <div className="tome-bar tome-bar-bottom">
        <button
          type="button"
          className="tome-action"
          disabled={saving}
          onClick={() => (dirty ? setLeaving(true) : onClose())}
        >
          Annulla
        </button>
        <button
          type="button"
          className="tome-action tome-action-primary"
          disabled={saving || disabled}
          onClick={onSave}
        >
          {saving && <Loader2 className="size-4 animate-spin" />}
          {saveLabel}
        </button>
      </div>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Uscire senza salvare?"
        description="Quello che hai scritto da quando hai iniziato andrà perso."
        confirmLabel="Esci senza salvare"
        onConfirm={onClose}
      />
    </>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="tome-margin-type block">{label}</span>
      {children}
    </label>
  );
}

/** Un titolo scritto direttamente sul foglio. */
export function TitleField({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="tome-title">
      <textarea
        rows={1}
        className="tome-field"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\n/g, " "))}
      />
    </div>
  );
}
