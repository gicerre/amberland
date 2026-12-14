import { UserRound } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Segnale unico (D-22) per "questa voce riguarda il tuo personaggio":
 * stesso aspetto in /pg, nell'Albo delle Imprese e ovunque serva.
 * Hairline e superficie, niente oro: è un'informazione, non una CTA.
 */
export function PcLinkBadge({
  name,
  own = true,
  className,
}: {
  /** Nome del personaggio: testo per gli screen reader. */
  name: string;
  /** false quando si guarda il personaggio di un altro (vista del Master). */
  own?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border border-hairline-strong bg-background/90 px-2 py-0.5 text-[11px] font-medium text-foreground/90",
        className
      )}
    >
      <UserRound aria-hidden className="size-3" />
      <span aria-hidden className="max-w-32 truncate">{own ? "Il tuo PG" : name}</span>
      <span className="sr-only">Riguarda {name}</span>
    </span>
  );
}
