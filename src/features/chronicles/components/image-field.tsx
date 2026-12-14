"use client";

import { ImagePlus, Loader2, X } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { uploadImage, type ImageFolder } from "@/lib/upload/image-service";

/** L'illustrazione di un foglio mentre lo si scrive: si mette, cambia, toglie. */
export function ImageField({
  value,
  folder,
  onChange,
  onBusy,
}: {
  value: string;
  folder: ImageFolder;
  onChange: (url: string) => void;
  /** Caricamento in corso: salvare ora perderebbe l'immagine. */
  onBusy?: (busy: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    onBusy?.(true);
    try {
      onChange(await uploadImage(folder, file));
    } catch (error) {
      toast.error("Caricamento immagine non riuscito", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setUploading(false);
      onBusy?.(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="mb-6 text-center">
      {value && (
        <Image
          src={value}
          alt=""
          width={1280}
          height={800}
          className="mx-auto h-auto max-h-[22rem] w-auto max-w-full"
        />
      )}
      <button
        type="button"
        className="tome-action"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <ImagePlus className="size-4" />
        )}
        {value ? "Cambia l'illustrazione" : "Aggiungi un'illustrazione"}
      </button>
      {value && (
        <button
          type="button"
          className="tome-action"
          disabled={uploading}
          onClick={() => onChange("")}
        >
          <X className="size-4" />
          Togli
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => void pick(event.target.files?.[0])}
      />
    </div>
  );
}
