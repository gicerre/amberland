"use client";

import {
  AArrowDown,
  AArrowUp,
  ChevronLeft,
  ChevronRight,
  List,
  Search,
  X,
} from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

const SIZES = [1, 1.125, 1.25, 1.4];
const SIZE_KEY = "amberland:tome:size";

/**
 * Il libro in mano: un foglio alla volta, dall'inizio alla fine, senza
 * comandi di modifica. Si sfoglia con i pulsanti o con le frecce.
 */
export function ReadingMode({
  children,
  sheetKey,
  onPrevious,
  onNext,
  onIndex,
  onSearch,
  onClose,
}: {
  children: ReactNode;
  sheetKey: string;
  /** Assenti al primo e all'ultimo foglio. */
  onPrevious?: () => void;
  onNext?: () => void;
  onIndex: () => void;
  onSearch: () => void;
  onClose: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);

  useEffect(() => {
    const saved = Number(localStorage.getItem(SIZE_KEY));
    if (saved > 0 && saved < SIZES.length) setSize(saved);
  }, []);
  const resize = (next: number) => {
    setSize(next);
    localStorage.setItem(SIZE_KEY, String(next));
  };

  // Voltata la pagina, si riparte dall'alto e il fuoco la segue.
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
    scroller.current?.focus({ preventScroll: true });
  }, [sheetKey]);

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          className="tome tome-reader"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            scroller.current?.focus();
          }}
          onKeyDown={(event) => {
            // Le note a margine si scrivono anche qui: lì le frecce servono.
            if (event.target instanceof HTMLTextAreaElement) return;
            // Un menu aperto manda i suoi tasti fin qui.
            if (!event.currentTarget.contains(event.target as Node)) return;
            if (event.key === "ArrowLeft") onPrevious?.();
            if (event.key === "ArrowRight") onNext?.();
          }}
        >
          <DialogPrimitive.Title className="sr-only">
            Cronache, in lettura
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Volta pagina con le frecce. Esc chiude la lettura.
          </DialogPrimitive.Description>
          <div className="tome-reader-bar">
            <button type="button" className="tome-reader-action" onClick={onClose}>
              <X className="size-5" />
              Chiudi
            </button>
            <span className="flex-1" />
            <button
              type="button"
              className="tome-reader-action"
              aria-label="Testo più piccolo"
              disabled={size === 0}
              onClick={() => resize(size - 1)}
            >
              <AArrowDown className="size-5" />
            </button>
            <button
              type="button"
              className="tome-reader-action"
              aria-label="Testo più grande"
              disabled={size === SIZES.length - 1}
              onClick={() => resize(size + 1)}
            >
              <AArrowUp className="size-5" />
            </button>
            <button
              type="button"
              className="tome-reader-action"
              aria-label="Cerca nel libro"
              onClick={onSearch}
            >
              <Search className="size-5" />
            </button>
            <button
              type="button"
              className="tome-reader-action"
              aria-label="Indice"
              onClick={onIndex}
            >
              <List className="size-5" />
            </button>
          </div>

          <div
            ref={scroller}
            tabIndex={-1}
            className="tome-reader-page"
            style={{ "--tome-scale": SIZES[size] } as CSSProperties}
          >
            <div key={sheetKey} className="tome-leaf">
              {children}
            </div>
          </div>

          <nav aria-label="Volta pagina" className="tome-reader-turn">
            <button
              type="button"
              className="tome-reader-action"
              disabled={!onPrevious}
              onClick={onPrevious}
            >
              <ChevronLeft className="size-5" />
              Precedente
            </button>
            <button
              type="button"
              className="tome-reader-action"
              disabled={!onNext}
              onClick={onNext}
            >
              Successiva
              <ChevronRight className="size-5" />
            </button>
          </nav>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
