"use client";

import { Suspense } from "react";

import { HubShell, type HubSection } from "@/components/shared/hub-shell";
import { imageIcon } from "@/components/shared/image-icon";
import { ListPageHero } from "@/components/shared/list-page-hero";
import { LoadingScreen } from "@/components/shared/loading-screen";
import { useAuth } from "@/features/auth/auth-provider";
import { PcHeaderPanel } from "@/features/personal-area/components/pc-header-panel";
import { GoalsSection } from "@/features/personal-area/goals/goals-section";
import { TimelinePanel } from "@/features/personal-area/timeline/timeline-panel";
import { DiaryBook } from "@/features/party/diary/diary-book";
import { useSearchParamState } from "@/hooks/use-search-param-state";

/* ───────────────────────── ICONS ───────────────────────── */

const TargetIcon = imageIcon("/icons/target.png");
const BookIcon = imageIcon("/icons/book.png");

/* ───────────────────────── SECTIONS ───────────────────────── */

const SECTIONS: HubSection[] = [
  {
    value: "obiettivi",
    label: "Obiettivi",
    description: "La bacheca delle imprese",
    icon: TargetIcon,
  },
  {
    value: "diario",
    label: "Diario",
    description: "Le cronache personali",
    icon: BookIcon,
  },
];

/* ───────────────────────── PAGE ───────────────────────── */

const SECTION_VALUES = ["obiettivi", "diario"] as const;

export default function PersonalAreaPage() {
  // La sezione aperta sta nell'URL (useSearchParams → Suspense).
  return (
    <Suspense fallback={<LoadingScreen className="min-h-[60svh]" />}>
      <PersonalArea />
    </Suspense>
  );
}

function PersonalArea() {
  const { user } = useAuth();
  const [active, setActive] = useSearchParamState("sezione", "obiettivi", SECTION_VALUES);

  if (!user) {
    return <LoadingScreen className="min-h-[60svh]" />;
  }

  return (
    <>
      {/* Stesso schema del Party (D-17): hero compatto + HubShell */}
      {/* Nessuna illustrazione dedicata ancora: fondo neutro della hero. */}
      <ListPageHero
        alt="Area Personale"
        accent="var(--gold)"
        eyebrow="Il tomo privato"
        title="Area Personale"
        subtitle="Nessuno oltre te può sfogliarlo."
      />
      <HubShell
        headerPanel={<PcHeaderPanel />}
        sections={SECTIONS}
        active={active}
        onSelect={(value) => setActive(value as (typeof SECTION_VALUES)[number])}
        bareIcons
      >
        <div className="space-y-6">
          {active === "obiettivi" && <GoalsSection />}
          {active === "diario" && <DiaryBook scope="personal" />}

          {/* sempre visibile come layer secondario */}
          <TimelinePanel />
        </div>
      </HubShell>
    </>
  );
}
