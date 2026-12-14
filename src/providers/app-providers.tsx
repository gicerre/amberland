"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { useState } from "react";

import { LightboxProvider } from "@/components/shared/lightbox";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/features/auth/auth-provider";
import { ConflictHost } from "@/features/versions/conflict";

/**
 * Provider globali dell'applicazione: React Query, autenticazione,
 * configurazione animazioni e tooltip.
 */
export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            retry: 1,
            // Al tavolo il telefono si blocca e si riapre di continuo: al
            // ritorno sulla pagina i dati più vecchi di un minuto si
            // ricaricano (D-3, D-18). Le query fresche non vengono toccate.
            refetchOnWindowFocus: true,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MotionConfig reducedMotion="user">
          <TooltipProvider delayDuration={200}>
            <LightboxProvider>{children}</LightboxProvider>
            <ConflictHost />
          </TooltipProvider>
        </MotionConfig>
      </AuthProvider>
    </QueryClientProvider>
  );
}
