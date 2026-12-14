"use client";

import { Heart, RefreshCw, Shield, Skull } from "lucide-react";
import Link from "next/link";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { hpStatus } from "@/features/characters/codex/derive";
import { CONDITION_KIND_STYLES } from "@/features/characters/constants";
import { normalizeSheet, usePartyCharacters } from "@/features/characters/data";
import { cn } from "@/lib/utils";
import type { Entity } from "@/types/entities";

const MAX_CONDITIONS = 3;

/**
 * Striscia del party per il Tavolo di regia (D-19, D-21): un colpo d'occhio
 * su PF, CA e condizioni di ogni PG, con lo stesso linguaggio della vista
 * del giocatore (D-22). Un tocco apre il PG in /pg come "Vista del Master".
 * Solo Master: il dato (usePartyCharacters) non viene nemmeno richiesto
 * dagli altri ruoli.
 */
export function PartyStrip() {
  const { data: characters, isLoading, isError, dataUpdatedAt, refetch, isFetching } =
    usePartyCharacters();

  const updated = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <section aria-labelledby="party-strip-title" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2
          id="party-strip-title"
          className="font-heading text-lg font-semibold tracking-wide text-foreground"
        >
          Il party
        </h2>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          {updated && <span aria-live="polite">Aggiornato alle {updated}</span>}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Aggiorna il party"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="size-11"
          >
            <RefreshCw className={cn("size-4", isFetching && "animate-spin motion-reduce:animate-none")} />
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <p className="rounded-xl border border-dashed border-hairline-strong p-4 text-sm text-muted-foreground">
          Impossibile leggere le schede del party. Riprova tra poco.
        </p>
      ) : !characters || characters.length === 0 ? (
        <p className="rounded-xl border border-dashed border-hairline-strong p-4 text-sm text-muted-foreground">
          Nessun personaggio nel party.
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {characters.map((character) => (
            <li key={character.id}>
              <PartyStripCard character={character} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PartyStripCard({ character }: { character: Entity }) {
  const sheet = normalizeSheet(character.sheet);
  const { pct, low, down, unset, barColor } = hpStatus(sheet.currentHp, sheet.maxHp);
  const portrait = sheet.tokenUrl || character.imageUrl;
  const dead = character.fields.status === "DEAD";
  const conditions = sheet.conditions.slice(0, MAX_CONDITIONS);
  const extra = sheet.conditions.length - conditions.length;
  const classes = sheet.classes
    .filter((entry) => entry.className)
    .map((entry) => `${entry.className} ${entry.level}`)
    .join(" · ");

  return (
    <Link
      href={`/pg?pg=${character.id}`}
      className={cn(
        "flex min-h-20 items-center gap-3 rounded-xl border bg-surface-1 p-3 transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:outline-none",
        down ? "border-crimson/70" : low ? "border-crimson/40" : "border-hairline hover:border-hairline-strong",
        dead && "opacity-60"
      )}
    >
      <Avatar className="size-11 shrink-0 border border-hairline-strong">
        {portrait && <AvatarImage src={portrait} alt="" className="object-cover" />}
        <AvatarFallback className="bg-surface-3 font-heading text-base text-foreground/80">
          {character.name.charAt(0).toUpperCase()}
        </AvatarFallback>
      </Avatar>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-heading text-[15px] font-semibold text-foreground">
            {character.name}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            <Shield aria-hidden className="size-3.5" />
            <span className="sr-only">Classe armatura</span>
            <strong className="font-heading text-sm text-foreground tabular-nums">
              {sheet.armorClass || "—"}
            </strong>
          </span>
        </div>

        {/* PF: stessa barra e stesse soglie della vista del giocatore */}
        <div className="flex items-center gap-2">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
            <span className={cn("block h-full rounded-full", barColor)} style={{ width: `${pct}%` }} />
          </span>
          <span className="flex shrink-0 items-center gap-1 font-heading text-sm font-bold text-foreground tabular-nums">
            <Heart aria-hidden className={cn("size-3", low ? "text-crimson-bright" : "text-muted-foreground")} />
            <span className="sr-only">Punti ferita</span>
            {unset ? (
              <span className="text-xs font-normal text-muted-foreground">non impostati</span>
            ) : (
              <>
                {sheet.currentHp}
                <span className="text-xs font-normal text-muted-foreground">/{sheet.maxHp}</span>
                {sheet.tempHp > 0 && (
                  <span className="text-xs text-arcane-bright">+{sheet.tempHp}</span>
                )}
              </>
            )}
          </span>
        </div>

        <div className="flex min-h-5 flex-wrap items-center gap-1">
          {down && (
            <span className="flex items-center gap-1 rounded border border-crimson/60 px-1.5 text-[11px] font-semibold text-crimson-light">
              <Skull aria-hidden className="size-3" />A terra
            </span>
          )}
          {sheet.exhaustion > 0 && (
            <span className="rounded border border-ember/50 px-1.5 text-[11px] font-semibold text-ember-bright">
              Indebolimento {sheet.exhaustion}
            </span>
          )}
          {conditions.map((condition) => (
            <span
              key={condition.id}
              className={cn("rounded border px-1.5 text-[11px] font-semibold", CONDITION_KIND_STYLES[condition.kind])}
            >
              {condition.name}
            </span>
          ))}
          {extra > 0 && <span className="text-[11px] text-muted-foreground">+{extra}</span>}
          {!down && sheet.exhaustion === 0 && sheet.conditions.length === 0 && (
            <span className="truncate text-xs text-muted-foreground">{classes || "Nessuna condizione"}</span>
          )}
        </div>
      </div>
    </Link>
  );
}
