"use client";

import { AlertTriangle, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { LoadingScreen } from "@/components/shared/loading-screen";
import { useAuth } from "@/features/auth/auth-provider";

import { useMyCharacter } from "../data";
import { PcCreationWizard } from "./pc-creation-wizard";

const PcCreationContext = createContext<{ openWizard: () => void } | null>(null);

/** Riapre il wizard di creazione (es. dall'invito nella vista /pg). */
export function usePcCreation() {
  return useContext(PcCreationContext);
}

function skipKey(uid: string) {
  return `amberland:pc-wizard-skipped:${uid}`;
}

/**
 * Gate del primo accesso: un giocatore (PLAYER) senza personaggio viene
 * accompagnato dal wizard di creazione guidata. Può rimandarla ed esplorare
 * l'app (D-17): la scelta resta su questo dispositivo e /pg lo invita a
 * creare il PG. Master e Admin sono esenti.
 */
export function PcCreationGate({ children }: { children: React.ReactNode }) {
  const { role, user } = useAuth();
  const isPlayer = role === "PLAYER";
  const { data: myCharacter, isLoading, isError } = useMyCharacter();
  // Appena creato: entriamo subito, senza aspettare il refetch della query.
  const [justCreated, setJustCreated] = useState(false);
  const [warningDismissed, setWarningDismissed] = useState(false);
  // null = non ancora letto dal dispositivo.
  const [skipped, setSkipped] = useState<boolean | null>(null);

  useEffect(() => {
    if (!user) return;
    try {
      setSkipped(localStorage.getItem(skipKey(user.uid)) === "1");
    } catch {
      setSkipped(false);
    }
  }, [user]);

  const setSkip = useCallback(
    (value: boolean) => {
      setSkipped(value);
      if (!user) return;
      try {
        if (value) localStorage.setItem(skipKey(user.uid), "1");
        else localStorage.removeItem(skipKey(user.uid));
      } catch {
        /* storage non disponibile: vale per questa sessione */
      }
    },
    [user]
  );

  const openWizard = useCallback(() => setSkip(false), [setSkip]);

  // Esenti: Master/Admin. Chi ha già un PC (o lo ha appena creato) entra.
  if (!isPlayer) return <>{children}</>;
  if (myCharacter || justCreated) return <>{children}</>;
  // Verifica ancora in corso: non mostrare la creazione (evita il "flash").
  if (isLoading || skipped === null) return <LoadingScreen />;
  // Se non riusciamo a verificare (es. permessi/offline) NON intrappolare il
  // giocatore in un loop di creazione: lo facciamo entrare, ma lo avvisiamo.
  if (isError) {
    return (
      <>
        {!warningDismissed && (
          <PcCheckWarning onDismiss={() => setWarningDismissed(true)} />
        )}
        {children}
      </>
    );
  }
  if (skipped) {
    return (
      <PcCreationContext.Provider value={{ openWizard }}>
        {children}
      </PcCreationContext.Provider>
    );
  }

  return (
    <PcCreationWizard
      onCreated={() => {
        setSkip(false);
        setJustCreated(true);
      }}
      onSkip={() => setSkip(true)}
    />
  );
}

/**
 * Avviso mostrato quando non riusciamo a verificare il personaggio del
 * giocatore (tipicamente regole Firestore non aggiornate): lo lasciamo
 * entrare ma segnaliamo il possibile problema di permessi.
 */
function PcCheckWarning({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="fixed inset-x-0 top-0 z-[60] flex justify-center px-4 pt-3">
      <div className="elev-2 flex w-full max-w-2xl items-start gap-3 rounded-xl border border-ember-bright/40 bg-ember-deep/95 px-4 py-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-ember-bright" />
        <div className="flex-1 text-sm">
          <p className="font-semibold text-ember-bright">
            Impossibile verificare il tuo personaggio
          </p>
          <p className="mt-0.5 text-parchment-dark/85">
            Probabile problema di permessi (regole Firestore non aggiornate).
            Puoi comunque usare l&rsquo;app, ma alcune funzioni potrebbero non
            funzionare: avvisa il Master di ripubblicare le regole.
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Chiudi avviso"
          className="shrink-0 rounded-md p-1 text-ember-bright/70 transition-colors hover:bg-ember/15 hover:text-ember-bright"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
