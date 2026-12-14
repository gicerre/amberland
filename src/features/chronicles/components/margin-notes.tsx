"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { useTome } from "./tome-context";

/** Le note personali a margine di una pagina o di una registrazione. */
export function MarginNotes({
  itemKey,
  adding,
  onDone,
}: {
  itemKey: string;
  /** Si sta scrivendo una nota nuova. */
  adding: boolean;
  onDone: () => void;
}) {
  const { reader } = useTome();
  const [editing, setEditing] = useState<string | null>(null);
  const notes = Object.entries(reader.reader.notes)
    .filter(([, note]) => note.key === itemKey)
    .sort(([, a], [, b]) => a.at - b.at);

  if (notes.length === 0 && !adding) return null;
  return (
    <aside className="tome-scholia" aria-label="Le tue note a margine">
      {notes.map(([id, note]) =>
        editing === id ? (
          <NoteField
            key={id}
            initial={note.text}
            onSave={(text) => {
              reader.saveNote(id, itemKey, text);
              setEditing(null);
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <div key={id} className="flex items-start gap-1">
            <p className="min-w-0 flex-1 py-2 whitespace-pre-line wrap-anywhere">
              {note.text}
            </p>
            <button
              type="button"
              className="tome-action"
              aria-label="Modifica la nota"
              onClick={() => setEditing(id)}
            >
              <Pencil className="size-4" />
            </button>
            <button
              type="button"
              className="tome-action"
              aria-label="Togli la nota"
              onClick={() => reader.removeNote(id)}
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        )
      )}
      {adding && (
        <NoteField
          initial=""
          onSave={(text) => {
            reader.saveNote(null, itemKey, text);
            onDone();
          }}
          onCancel={onDone}
        />
      )}
      <p className="tome-row-note">Solo tu vedi queste note.</p>
    </aside>
  );
}

function NoteField({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <div>
      <textarea
        autoFocus
        rows={2}
        className="tome-field"
        aria-label="Nota a margine"
        placeholder="Un pensiero, un dubbio, un indizio…"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="mt-1 flex justify-end gap-1">
        <button type="button" className="tome-action" onClick={onCancel}>
          Annulla
        </button>
        <button
          type="button"
          className="tome-action tome-action-primary"
          disabled={!text.trim()}
          onClick={() => onSave(text)}
        >
          Annota
        </button>
      </div>
    </div>
  );
}
