"use client";

import { X, type LucideIcon } from "lucide-react";
import { forwardRef, type ReactNode } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import type { Certainty } from "../engine/insights";
import type { ConfidenceLevel } from "../engine/suggestions";

/* ============================================================
 * Mattoni UI della mappa — Obsidian: hairline, vetro solo sui layer
 * flottanti, oro solo sullo stato attivo. Ogni icona ha un tooltip.
 * ============================================================ */

interface ToolButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  active?: boolean;
  badge?: number | null;
  side?: "top" | "bottom" | "left" | "right";
}

export const ToolButton = forwardRef<HTMLButtonElement, ToolButtonProps>(function ToolButton(
  { icon: Icon, label, shortcut, active, badge, side = "bottom", className, ...props },
  ref
) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={ref}
          type="button"
          aria-label={label}
          aria-pressed={active}
          className={cn(
            "relative inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors",
            "hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
            "disabled:pointer-events-none disabled:opacity-40",
            active && "bg-surface-2 text-gold",
            className
          )}
          {...props}
        >
          <Icon className="size-[18px]" aria-hidden />
          {badge ? (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-gold px-1 text-[10px] leading-4 font-semibold text-[#0a0c10] tabular-nums">
              {badge > 99 ? "99+" : badge}
            </span>
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {shortcut ? (
          <kbd className="ml-1 rounded border border-hairline-strong px-1 text-[11px] text-muted-foreground">
            {shortcut}
          </kbd>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
});

export function Chip({
  active,
  onClick,
  children,
  title,
  className,
  disabled,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12.5px] transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 disabled:opacity-40",
        active
          ? "border-gold/45 bg-gold/[0.08] text-parchment"
          : "border-hairline text-muted-foreground hover:border-hairline-strong hover:text-foreground",
        className
      )}
    >
      {children}
    </button>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        {children}
      </h3>
      {action}
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  onClose,
  children,
  side,
  className,
  headerExtra,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  side: "left" | "right";
  className?: string;
  headerExtra?: ReactNode;
}) {
  return (
    <aside
      className={cn(
        "glass elev-3 pointer-events-auto absolute z-20 flex flex-col overflow-hidden rounded-xl",
        // Mobile: foglio dal basso a tutta larghezza. Desktop: colonna laterale.
        "inset-x-2 bottom-2 max-h-[72%] sm:inset-x-auto sm:top-[60px] sm:bottom-14 sm:max-h-none sm:w-[360px]",
        side === "left" ? "sm:left-3" : "sm:right-3",
        "animate-in fade-in-0 duration-200 motion-reduce:animate-none",
        className
      )}
    >
      <header className="flex items-start gap-2 border-b border-hairline px-4 pt-3 pb-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-heading text-[15px] tracking-wide text-parchment">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p> : null}
        </div>
        {headerExtra}
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi pannello"
          className="-mr-1 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        >
          <X className="size-4" />
        </button>
      </header>
      {children}
    </aside>
  );
}

const CERTAINTY: Record<Certainty, { label: string; className: string; hint: string }> = {
  certain: {
    label: "Problema certo",
    className: "border-[#E06A5E]/40 text-[#F0928A]",
    hint: "Fatto strutturale verificabile nei dati (duplicato identico, riferimento rotto).",
  },
  possible: {
    label: "Da verificare",
    className: "border-[#F0A45A]/40 text-[#F4BC84]",
    hint: "Possibile incongruenza: controllala, potrebbe anche essere voluta.",
  },
  narrative: {
    label: "Particolarità",
    className: "border-[#A79AE6]/40 text-[#C3B9F0]",
    hint: "Particolarità narrativa: non è un errore, solo qualcosa di notevole.",
  },
  metric: {
    label: "Misura di rete",
    className: "border-hairline-strong text-muted-foreground",
    hint: "Calcolo sul grafo dei legami registrati (centralità, gruppi, percorsi).",
  },
};

export function CertaintyBadge({ certainty }: { certainty: Certainty }) {
  const item = CERTAINTY[certainty];
  return (
    <span
      title={item.hint}
      className={cn(
        "inline-flex shrink-0 items-center rounded border px-1.5 py-px text-[10.5px] font-medium tracking-wide",
        item.className
      )}
    >
      {item.label}
    </span>
  );
}

export const certaintyLabel = (certainty: Certainty) => CERTAINTY[certainty].label;

const LEVEL: Record<ConfidenceLevel, string> = {
  alta: "border-[#6CC9A0]/40 text-[#8FD9B7]",
  media: "border-[#EACB77]/40 text-[#EFD99A]",
  bassa: "border-hairline-strong text-muted-foreground",
};

export function ConfidenceBadge({
  level,
  confidence,
}: {
  level: ConfidenceLevel;
  confidence: number;
}) {
  return (
    <span
      title={`Confidenza stimata ${Math.round(confidence * 100)}%: è un'ipotesi, non un legame registrato.`}
      className={cn(
        "inline-flex shrink-0 items-center rounded border px-1.5 py-px text-[10.5px] font-medium",
        LEVEL[level]
      )}
    >
      Ipotesi · confidenza {level}
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="px-1 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}
