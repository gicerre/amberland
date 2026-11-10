"use client";

import { ChevronRight, ScrollText, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth/auth-provider";
import { CodexProvider } from "@/features/characters/codex/codex-context";
import {
  CombatScreen,
  isTableTab,
  type TableTab,
} from "@/features/characters/codex/combat-mode";
import { PcLinkBadge } from "@/features/characters/components/pc-link-badge";
import { usePcCreation } from "@/features/characters/components/pc-creation-gate";
import {
  setActiveCharacterId,
  useMyCharacter,
  usePcLinkedIds,
} from "@/features/characters/data";
import { QuestStatusIcon } from "@/features/entities/components/quest-status-icon";
import {
  useEntitiesByType,
  useEntity,
  useEntityPrivate,
} from "@/features/entities/data";

/**
 * /pg — il personaggio al tavolo.
 * Indirizzo stabile: blocco schermo, refresh o "indietro" riportano
 * esattamente qui, sulla stessa scheda (?t=magic …).
 * `?pg=<id>` apre un personaggio preciso: un altro dei propri PG, o —
 * per il Master — qualunque personaggio con scheda (D-17).
 */
export default function MyCharacterPage() {
  return (
    <Suspense fallback={<TableSkeleton />}>
      <MyCharacterTable />
    </Suspense>
  );
}

function MyCharacterTable() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { isMaster, user } = useAuth();
  const pcCreation = usePcCreation();
  const raw = params.get("t");
  const tab: TableTab = isTableTab(raw) ? raw : "arsenal";

  // Senza ?pg si apre il PG attivo (lo stesso di topbar e Area Personale).
  const { data: active, all: mine, isLoading: mineLoading } = useMyCharacter();
  const requested = params.get("pg");
  const targetId = requested ?? active?.id;

  // Aprire un proprio PG con ?pg lo rende quello attivo ovunque (D-20).
  const requestedIsMine = Boolean(requested && mine.some((pc) => pc.id === requested));
  useEffect(() => {
    if (user && requested && requestedIsMine && requested !== active?.id) {
      setActiveCharacterId(user.uid, requested);
    }
  }, [user, requested, requestedIsMine, active?.id]);
  // La query della singola entità è quella che il Codex aggiorna in modo
  // ottimistico: i PF cambiano sullo schermo nell'istante del tocco.
  const { data: entity, isLoading } = useEntity(targetId);
  const isNpc = Boolean(entity) && entity?.fields.kind !== "PC";
  // NPC completi: la scheda è riservata al Master.
  const { data: privateData, isLoading: privateLoading } = useEntityPrivate(
    isMaster && isNpc ? entity?.id : undefined
  );

  const setTab = useCallback(
    (next: TableTab) => {
      const query = new URLSearchParams(params.toString());
      query.set("t", next);
      router.replace(`${pathname}?${query.toString()}`, { scroll: false });
    },
    [params, pathname, router]
  );

  const loading =
    (!requested && mineLoading) ||
    (Boolean(targetId) && isLoading) ||
    (isMaster && isNpc && privateLoading);
  if (loading) return <TableSkeleton />;

  const isOwnPc = Boolean(entity && mine.some((pc) => pc.id === entity.id));
  const hasSheet =
    entity?.type === "character" &&
    (isNpc ? Boolean(privateData?.reservedSheet) : Boolean(entity.sheet));

  if (!entity || !hasSheet) {
    return (
      <EmptyState
        icon={Users}
        title={targetId ? "Scheda non disponibile" : "Nessun personaggio"}
        description={
          targetId
            ? "Questo personaggio non ha una scheda da usare al tavolo, o non hai i permessi per vederla."
            : "Questa vista mostra il tuo eroe durante la sessione. Non hai ancora un personaggio collegato al tuo account."
        }
        action={
          !targetId && pcCreation ? (
            <Button onClick={pcCreation.openWizard}>Crea il tuo personaggio</Button>
          ) : (
            <Button variant="outline" asChild>
              <Link href="/party">Vai al Party</Link>
            </Button>
          )
        }
      />
    );
  }

  return (
    <CodexProvider entity={entity} reservedSheet={privateData?.reservedSheet}>
      <CombatScreen
        tab={tab}
        onTabChange={setTab}
        stickyClassName="top-12 sm:top-13 lg:top-0"
        exit={
          <Button variant="outline" size="sm" asChild className="min-h-11 shrink-0">
            <Link href={`/entita/${entity.id}`} aria-label="Apri la scheda completa">
              <ScrollText className="size-4" />
              <span className="hidden sm:inline">Scheda</span>
            </Link>
          </Button>
        }
        footer={
          <ActiveQuests
            characterId={entity.id}
            characterName={entity.name}
            own={isOwnPc}
          />
        }
        switchable={
          isOwnPc
            ? {
                characters: mine,
                onSwitch: (id) => {
                  const query = new URLSearchParams(params.toString());
                  query.set("pg", id);
                  router.replace(`${pathname}?${query.toString()}`, { scroll: false });
                },
              }
            : undefined
        }
      />
    </CodexProvider>
  );
}

/**
 * "Adesso" (D-16): le quest in corso, a un tocco. Quelle collegate al PG
 * vengono prima, con lo stesso segnale usato nell'Albo (D-19, D-22).
 */
function ActiveQuests({
  characterId,
  characterName,
  own,
}: {
  characterId: string;
  characterName: string;
  own: boolean;
}) {
  const { data: quests, isLoading } = useEntitiesByType("quest");
  const linked = usePcLinkedIds(characterId);
  const active = (quests ?? [])
    .filter((quest) => quest.fields.status === "ACTIVE")
    .sort((a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id)));

  if (isLoading || active.length === 0) return null;

  return (
    <section aria-labelledby="active-quests-title" className="space-y-2">
      <h2
        id="active-quests-title"
        className="px-1 text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase"
      >
        Quest in corso
      </h2>
      <ul className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-surface-1">
        {active.slice(0, 4).map((quest) => (
          <li key={quest.id}>
            <Link
              href={`/entita/${quest.id}`}
              className="flex min-h-12 items-center gap-3 px-3 py-2 transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
            >
              <QuestStatusIcon status={String(quest.fields.status)} className="size-7 shrink-0" />
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                {quest.name}
              </span>
              {linked.has(quest.id) && <PcLinkBadge name={characterName} own={own} />}
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
      {active.length > 4 && (
        <Link
          href="/quest"
          className="flex min-h-11 items-center px-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Tutte le quest in corso ({active.length})
        </Link>
      )}
    </section>
  );
}

function TableSkeleton() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Skeleton className="h-28 rounded-xl" />
      <Skeleton className="h-72 rounded-xl" />
      <Skeleton className="h-40 rounded-xl" />
    </div>
  );
}
