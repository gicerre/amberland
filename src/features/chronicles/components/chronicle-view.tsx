"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { LoadingScreen } from "@/components/shared/loading-screen";
import type { Entity } from "@/types/entities";

/**
 * `/entita/<id>` di una cronaca: una pagina non vive fuori dal libro,
 * quindi lo si apre nel punto giusto.
 */
export function ChronicleView({ entity }: { entity: Entity }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/cronache?pagina=${entity.id}`);
  }, [router, entity.id]);
  return <LoadingScreen className="min-h-[60svh]" />;
}
