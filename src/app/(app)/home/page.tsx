"use client";

import { Crown, Sparkles, Swords } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { imageIcon } from "@/components/shared/image-icon";
import { ListPageHero } from "@/components/shared/list-page-hero";
import { richTextToPlainText } from "@/components/shared/rich-text-utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth/auth-provider";
import { QuestStatusIcon } from "@/features/entities/components/quest-status-icon";
import { useAllEntities } from "@/features/entities/data";
import { ENTITY_REGISTRY, readyToReveal } from "@/features/entities/registry";
import { PartyStrip } from "@/features/party/components/party-strip";
import { cn, formatDate, timestampToDate } from "@/lib/utils";
import type { Entity } from "@/types/entities";
import type { Role } from "@/types/models";

/* ───────────────────────── ICONS ───────────────────────── */

const WorldIcon = imageIcon("/icons/world.png");
const CrossArmyIcon = imageIcon("/icons/cross_army.png");
const FlameIcon = imageIcon("/icons/flame.png");
const ActiveIcon = imageIcon("/icons/attiva.png");
const CharactersIcon = imageIcon("/icons/characters.png");

/* ───────────────────────── ROLES ───────────────────────── */

const ROLE_GREETINGS: Record<Role, string> = {
  ADMIN: "Custode del Regno, le chiavi di Amberland sono nelle tue mani.",
  MASTER: "Tessitore di storie, il regno attende le tue cronache.",
  PLAYER: "Eroe di Amberland, nuove avventure ti chiamano.",
  VISITOR: "Viaggiatore, esplora pure le cronache di Amberland.",
};

const PLACE_TYPES = new Set<Entity["type"]>(["world", "region", "city", "location"]);

/* ───────────────────────── PAGE ───────────────────────── */

/**
 * /home — per Master e Admin è il **Tavolo di regia** (D-19, D-21): la
 * sintesi immediata di party e campagna, che è anche il punto di partenza
 * in sessione (la striscia apre i PG in "Vista del Master"). Le operazioni
 * di preparazione stanno in /master, raggiungibile dalla stessa sezione
 * "Regia" della navigazione: un solo ambiente, due contesti.
 *
 * Per giocatori e visitatori è la panoramica della campagna. I blocchi del
 * Master non vengono montati (né i loro dati richiesti) per gli altri ruoli;
 * le Rules restano comunque l'autorità sui dati riservati.
 */
export default function HomePage() {
  const { profile, role, isMaster } = useAuth();
  const { data: entities, isLoading } = useAllEntities();

  const activeQuests = useMemo(
    () =>
      (entities ?? [])
        .filter((e) => e.type === "quest" && e.fields.status === "ACTIVE")
        .slice(0, 5),
    [entities]
  );

  const recentEntities = useMemo(
    () =>
      [...(entities ?? [])]
        .sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0))
        .slice(0, 5),
    [entities]
  );

  const stats = useMemo(() => {
    const all = entities ?? [];
    return {
      active: all.filter((e) => e.type === "quest" && e.fields.status === "ACTIVE").length,
      characters: all.filter((e) => e.type === "character").length,
      places: all.filter((e) => PLACE_TYPES.has(e.type)).length,
    };
  }, [entities]);

  return (
    <div className="space-y-8">
      {isMaster ? (
        <ListPageHero
          src="/images/home.webp"
          alt="Tavolo di regia"
          accent="var(--gold-bright)"
          eyebrow="Regia"
          title="Tavolo di regia"
          subtitle="Il party e la campagna a colpo d'occhio, prima e durante la sessione."
          actions={
            <Button variant="outline" asChild>
              <Link href="/master">
                <Crown className="size-4" />
                Preparazione
              </Link>
            </Button>
          }
        />
      ) : (
        <ListPageHero
          src="/images/home.webp"
          alt="Bentornato in Amberland"
          accent="var(--gold-bright)"
          eyebrow="Le cronache continuano"
          title={`Bentornato, ${profile?.username ?? "viandante"}`}
          subtitle={role ? ROLE_GREETINGS[role] : undefined}
          actions={
            <div className="flex flex-wrap items-center justify-center gap-2 md:gap-3">
              <StatChip icon={ActiveIcon} value={stats.active} label="in corso" />
              <StatChip icon={CharactersIcon} value={stats.characters} label="personaggi" />
              <StatChip icon={WorldIcon} value={stats.places} label="luoghi" />
            </div>
          }
        />
      )}

      {/* Solo Master/Admin: PF, CA e condizioni del party */}
      {isMaster && <PartyStrip />}

      <div className="grid gap-6 lg:grid-cols-3">
        <HomePanel
          className="lg:col-span-2"
          icon={<CrossArmyIcon className="size-12" />}
          title="Imprese in corso"
        >
          {isLoading ? (
            <WidgetSkeleton rows={3} />
          ) : activeQuests.length === 0 ? (
            <EmptyState
              className="border-0 bg-transparent py-8"
              icon={Swords}
              title="Nessuna impresa in corso"
              description="Le bacheche sono vuote."
            />
          ) : (
            <ul className="space-y-1.5">
              {activeQuests.map((q) => (
                <li key={q.id}>
                  <Link
                    href={`/entita/${q.id}`}
                    className="group flex min-h-12 items-center gap-3 rounded-lg border border-transparent px-2.5 py-2 hover:border-hairline-strong hover:bg-surface-2"
                  >
                    <QuestStatusIcon status={String(q.fields.status)} className="size-9" />
                    <div className="min-w-0">
                      <div className="truncate font-heading group-hover:text-foreground">
                        {q.name}
                      </div>
                      <div className="truncate text-sm text-muted-foreground">
                        {richTextToPlainText(q.description)}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </HomePanel>

        <div className="space-y-6">
          {isMaster && <RevealPanel entities={entities ?? []} />}

          <HomePanel icon={<FlameIcon className="size-12" />} title="Ultime modifiche">
            {isLoading ? (
              <WidgetSkeleton rows={4} />
            ) : (
              <ul className="space-y-3">
                {recentEntities.map((e) => {
                  const cfg = ENTITY_REGISTRY[e.type];
                  const Icon = cfg.icon;
                  return (
                    <li key={e.id} className="border-b border-hairline pb-3 last:border-0 last:pb-0">
                      <Link href={`/entita/${e.id}`} className="group flex gap-2">
                        <Icon className="size-4 text-muted-foreground group-hover:text-foreground" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm group-hover:text-foreground">{e.name}</div>
                          <div className="text-xs text-muted-foreground">
                            Aggiornata {formatDate(timestampToDate(e.updatedAt))}
                          </div>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </HomePanel>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── COMPONENTS ───────────────────────── */

/**
 * Promemoria per il Master: quanti segreti sono pronti. La rivelazione vera
 * resta in Preparazione (/master), con la sua cerimonia: niente duplicati.
 */
function RevealPanel({ entities }: { entities: Entity[] }) {
  const ready = useMemo(() => readyToReveal(entities), [entities]);
  if (ready.length === 0) return null;
  return (
    <section className="rounded-2xl border border-ember/40 bg-surface-1 p-5">
      <header className="mb-3 flex items-center gap-2">
        <Sparkles aria-hidden className="size-4 text-ember-bright" />
        <h2 className="font-heading font-bold text-foreground">
          {ready.length === 1 ? "1 segreto pronto" : `${ready.length} segreti pronti`}
        </h2>
      </header>
      <ul className="mb-3 space-y-1 text-sm text-muted-foreground">
        {ready.slice(0, 3).map((entity) => (
          <li key={entity.id} className="truncate">
            {entity.name}
          </li>
        ))}
      </ul>
      <Button variant="outline" size="sm" asChild className="w-full">
        <Link href="/master">Rivela in Preparazione</Link>
      </Button>
    </section>
  );
}

function StatChip({
  icon: Icon,
  value,
  label,
}: {
  icon: React.ComponentType<{ className?: string }>;
  value: number;
  label: string;
}) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-hairline bg-surface-1/80 px-3.5 py-1.5">
      <Icon className="size-5 text-muted-foreground" />
      <strong className="font-heading tabular-nums text-parchment">{value}</strong>
      <span className="text-sm text-muted-foreground">{label}</span>
    </span>
  );
}

function HomePanel({
  icon,
  title,
  children,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "elev-1 relative overflow-hidden rounded-2xl border border-hairline bg-surface-1 p-5 sm:p-6",
        className
      )}
    >
      <header className="mb-4 flex items-center gap-2">
        <span aria-hidden>{icon}</span>
        <h2 className="font-heading font-bold text-parchment">{title}</h2>
      </header>
      {children}
    </section>
  );
}

function WidgetSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full bg-muted/60" />
      ))}
    </div>
  );
}
