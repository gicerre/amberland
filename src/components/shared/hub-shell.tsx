"use client";

import { useCallback, useRef } from "react";

import { cn } from "@/lib/utils";

/* ============================================================
 * HubShell — impianto condiviso da Area Personale e Party.
 *
 * Il titolo e l'immagine stanno nella ListPageHero sopra (uno solo
 * schema per tutti gli hub, D-17): qui ci sono il pannello di
 * contesto (PG o Party), la navigazione delle sezioni e il contenuto.
 *
 * Mobile: pill-tab compatte + swipe left/right + dot indicator.
 * Tablet/desktop: schede orizzontali con descrizione, stessa altezza.
 * ============================================================ */

/** Icona di sezione: componente lucide o wrapper immagine (PNG). */
export type HubIcon = React.ComponentType<{ className?: string }>;

export interface HubSection {
  value: string;
  label: string;
  description: string;
  icon: HubIcon;
}

const SWIPE_THRESHOLD = 55;

const COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
};

export function HubShell({
  headerPanel,
  sections,
  active,
  onSelect,
  children,
  bareIcons = false,
}: {
  headerPanel?: React.ReactNode;
  sections: HubSection[];
  active: string;
  onSelect: (value: string) => void;
  children: React.ReactNode;
  /** Icone illustrate (PNG): niente riquadro. */
  bareIcons?: boolean;
}) {
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const cols = COLS[sections.length] ?? "grid-cols-3";

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      if (touchStartX.current === null || touchStartY.current === null) return;
      const dx = e.changedTouches[0].clientX - touchStartX.current;
      const dy = e.changedTouches[0].clientY - touchStartY.current;
      touchStartX.current = null;
      touchStartY.current = null;
      // Ignora se il gesto è prevalentemente verticale (scroll)
      if (Math.abs(dy) > Math.abs(dx)) return;
      if (Math.abs(dx) < SWIPE_THRESHOLD) return;
      const idx = sections.findIndex((s) => s.value === active);
      if (dx < 0 && idx < sections.length - 1) {
        onSelect(sections[idx + 1].value);
      } else if (dx > 0 && idx > 0) {
        onSelect(sections[idx - 1].value);
      }
    },
    [sections, active, onSelect]
  );

  return (
    <div className="space-y-5">
      {/* Desktop: sezioni in colonna a sinistra, pannello di contesto a
          destra, stessa altezza (niente vuoti). Sotto lg: impilati. */}
      <div
        className={cn(
          "space-y-5 lg:space-y-0",
          headerPanel && "lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-5"
        )}
      >
      {headerPanel && <div className="lg:order-2">{headerPanel}</div>}

      {/* Nav mobile: pill-tab compatte */}
      <div className="sm:hidden">
        <div
          role="tablist"
          aria-label="Sezioni"
          className={cn("grid gap-0.5 rounded-xl border border-hairline-strong bg-surface-1 p-0.5", cols)}
        >
          {sections.map((section) => {
            const SectionIcon = section.icon;
            const isActive = section.value === active;
            return (
              <button
                key={section.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelect(section.value)}
                className={cn(
                  "relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:outline-none",
                  isActive ? "bg-surface-3 text-foreground" : "text-muted-foreground"
                )}
              >
                <SectionIcon
                  className={cn(
                    "transition-colors",
                    bareIcons ? "size-7" : "size-5",
                    isActive ? "text-gold" : "text-muted-foreground/80"
                  )}
                />
                <span className="font-heading text-[11px] leading-none font-bold tracking-wide">
                  {section.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Nav tablet/desktop: schede orizzontali compatte */}
      <div
        role="tablist"
        aria-label="Sezioni"
        className={cn(
          "hidden gap-3 sm:grid lg:order-1",
          cols,
          headerPanel && "lg:auto-rows-fr lg:grid-cols-1"
        )}
      >
        {sections.map((section) => {
          const SectionIcon = section.icon;
          const isActive = section.value === active;
          return (
            <button
              key={section.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelect(section.value)}
              className={cn(
                "group flex min-h-16 items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:outline-none",
                isActive
                  ? "elev-1 border-gold/50 bg-surface-2"
                  : "border-hairline bg-surface-1 hover:border-hairline-strong hover:bg-surface-2"
              )}
            >
              <SectionIcon
                className={cn(
                  "shrink-0 transition-colors",
                  bareIcons ? "size-10" : "size-6",
                  isActive ? "text-gold" : "text-muted-foreground group-hover:text-foreground"
                )}
              />
              <span className="min-w-0">
                <span
                  className={cn(
                    "block font-heading text-base font-bold tracking-wide",
                    isActive ? "text-foreground" : "text-foreground/85"
                  )}
                >
                  {section.label}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {section.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      </div>

      {/* Sezione attiva — swipe gesture su mobile */}
      <div
        className="touch-pan-y"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {children}

        {/* Dot indicator (mobile) */}
        {sections.length > 1 && (
          <div className="mt-6 flex justify-center gap-2 sm:hidden">
            {sections.map((s) => (
              <button
                key={s.value}
                type="button"
                aria-label={s.label}
                onClick={() => onSelect(s.value)}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-300",
                  s.value === active ? "w-6 bg-gold" : "w-1.5 bg-hairline-strong"
                )}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
