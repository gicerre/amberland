"use client";

import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import {
  Bold,
  Heading,
  ImagePlus,
  Italic,
  List,
  Loader2,
  Minus,
  Quote,
  Redo2,
  Undo2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { MentionHoverArea } from "@/components/shared/entity-hover-card";
import { buildMentionSuggestion } from "@/components/shared/mention-suggestion";
import { buildExtensions } from "@/components/shared/rich-text";
import type { RichTextValue } from "@/components/shared/rich-text-utils";
import { uploadImage } from "@/lib/upload/image-service";
import type { Entity } from "@/types/entities";

/**
 * Il testo della pagina mentre lo si scrive, direttamente sul foglio.
 * Stesso formato dell'editor condiviso (Tiptap), ma con i soli segni che
 * servono a una cronaca.
 */
export function PageEditor({
  value,
  entities,
  onChange,
  label = "Testo della pagina",
  placeholder = "Scrivi qui la cronaca. Con @ citi un personaggio, un luogo, un oggetto…",
  compact = false,
}: {
  label?: string;
  placeholder?: string;
  /** Campo breve, senza la barra dei formati. */
  compact?: boolean;
  /** Testo iniziale: l'editor poi tiene il proprio stato. */
  value: RichTextValue;
  /** Voci citabili con «@». */
  entities: Entity[];
  onChange: (value: JSONContent) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // Le estensioni vivono fuori dal ciclo React: leggono da ref aggiornate.
  const entitiesRef = useRef(entities);
  entitiesRef.current = entities;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [extensions] = useState(() =>
    buildExtensions(
      placeholder,
      buildMentionSuggestion(() => entitiesRef.current)
    )
  );

  const editor = useEditor({
    extensions,
    content: (value ?? "") as JSONContent | string,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: `rich-text focus:outline-none ${compact ? "tome-field" : "min-h-64"}`,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
      },
    },
    onUpdate: ({ editor }) => onChangeRef.current(editor.getJSON()),
  });

  if (!editor) return <div className={compact ? "min-h-11" : "min-h-64"} />;
  if (compact) return <EditorContent editor={editor} />;

  const insertImage = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage("chronicle", file);
      editor.chain().focus().setImage({ src: url }).run();
    } catch (error) {
      toast.error("Caricamento immagine non riuscito", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const chain = () => editor.chain().focus();
  const marks = [
    { label: "Grassetto", icon: Bold, on: editor.isActive("bold"), run: () => chain().toggleBold().run() },
    { label: "Corsivo", icon: Italic, on: editor.isActive("italic"), run: () => chain().toggleItalic().run() },
    { label: "Titoletto", icon: Heading, on: editor.isActive("heading"), run: () => chain().toggleHeading({ level: 3 }).run() },
    { label: "Citazione", icon: Quote, on: editor.isActive("blockquote"), run: () => chain().toggleBlockquote().run() },
    { label: "Elenco", icon: List, on: editor.isActive("bulletList"), run: () => chain().toggleBulletList().run() },
  ];

  return (
    <div>
      <div role="toolbar" aria-label="Formato del testo" className="tome-bar tome-bar-top">
        {marks.map(({ label, icon: Icon, on, run }) => (
          <button
            key={label}
            type="button"
            className="tome-action"
            title={label}
            aria-label={label}
            aria-pressed={on}
            onClick={run}
          >
            <Icon className="size-4" />
          </button>
        ))}
        <button
          type="button"
          className="tome-action"
          title="Separatore"
          aria-label="Separatore"
          onClick={() => chain().setHorizontalRule().run()}
        >
          <Minus className="size-4" />
        </button>
        <button
          type="button"
          className="tome-action"
          title="Immagine"
          aria-label="Inserisci un'immagine"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
        >
          {uploading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ImagePlus className="size-4" />
          )}
        </button>
        <button
          type="button"
          className="tome-action ml-auto"
          title="Annulla"
          aria-label="Annulla l'ultima modifica"
          disabled={!editor.can().undo()}
          onClick={() => chain().undo().run()}
        >
          <Undo2 className="size-4" />
        </button>
        <button
          type="button"
          className="tome-action"
          title="Ripristina"
          aria-label="Ripristina la modifica"
          disabled={!editor.can().redo()}
          onClick={() => chain().redo().run()}
        >
          <Redo2 className="size-4" />
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => void insertImage(event.target.files?.[0])}
      />
      <EditorContent editor={editor} />
    </div>
  );
}

/**
 * Il grassetto scritto con gli asterischi (**così**) si legge come grassetto.
 * Vale solo a schermo: la fonte non viene toccata.
 */
function withBold(node: JSONContent): JSONContent[] {
  if (node.type === "text" && node.text?.includes("**")) {
    return node.text
      .split(/(\*\*[^*]+\*\*)/)
      .filter(Boolean)
      .map((part) =>
        /^\*\*[^*]+\*\*$/.test(part)
          ? {
              ...node,
              text: part.slice(2, -2),
              marks: [
                ...(node.marks ?? []).filter((mark) => mark.type !== "bold"),
                { type: "bold" },
              ],
            }
          : { ...node, text: part }
      );
  }
  return [
    node.content ? { ...node, content: node.content.flatMap(withBold) } : node,
  ];
}

/** Il documento da leggere; un testo semplice tiene i suoi a capo. */
function toDocument(content: RichTextValue): JSONContent | string {
  if (!content) return "";
  if (typeof content !== "string") return withBold(content as JSONContent)[0];
  if (/<\w/.test(content)) return content;
  return withBold({
    type: "doc",
    content: content
      .split(/\n+/)
      .filter((line) => line.trim())
      .map((line) => ({
        type: "paragraph",
        content: [{ type: "text", text: line }],
      })),
  })[0];
}

/**
 * Il testo della pagina in lettura. Rispetto al renderer condiviso, le
 * citazioni compaiono come semplici nomi (senza «@») e il testo non viene
 * annunciato come un campo da compilare.
 */
export function PageText({ content }: { content: RichTextValue }) {
  const [extensions] = useState(() =>
    buildExtensions().map((extension) =>
      extension.name === "mention"
        ? extension.configure({
            renderHTML: ({
              node,
            }: {
              node: { attrs: { id?: string; label?: string } };
            }) => [
              "span",
              {
                class: "entity-mention",
                "data-type": "mention",
                "data-id": node.attrs.id,
              },
              node.attrs.label ?? "",
            ],
          })
        : extension
    )
  );
  const editor = useEditor({
    extensions,
    content: toDocument(content),
    editable: false,
    immediatelyRender: false,
    editorProps: { attributes: { role: "none" } },
  });

  useEffect(() => {
    if (editor && content) {
      editor.commands.setContent(toDocument(content));
    }
  }, [editor, content]);

  return (
    <MentionHoverArea>
      <EditorContent editor={editor} className="rich-text" />
    </MentionHoverArea>
  );
}
