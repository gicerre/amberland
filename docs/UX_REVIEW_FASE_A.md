# Amberland — Revisione UX/UI · Fase A: audit dello stato attuale

> Data: 9 novembre 2026 · Prerequisito: `docs/ANALISI_ARCHITETTURALE.md`
> (riferimenti `C-n` = criticità di quel documento).
>
> **Metodo e limiti.** Analisi **statica**: codice, route, componenti, stati.
> L'app **non è stata provata in esecuzione** (servono credenziali e un
> ambiente Firebase). I conteggi di tocchi e cambi di schermata sono
> **simulazioni teoriche** ricavate dal codice, non misurazioni. Lo segnalo
> ogni volta che conta.

---

## 1. Valutazione complessiva

**Qualità tecnica: alta. Completezza funzionale: alta per la campagna,
parziale per il tavolo. Qualità dell'esperienza durante il gioco: bassa.**

L'applicazione è stata progettata come **un'enciclopedia della campagna con
schede personaggio**, e in quel ruolo funziona: atlante, codex, cronache,
grafo, diario, borsa, ricerca globale. La navigazione riflette questa
origine: è organizzata per **tipo di contenuto** (Party, Atlante, Cronache,
Codex, Tomo), non per **momento d'uso** (preparo / gioco / ricordo).

Il momento in cui l'app dovrebbe aiutare di più — il turno al tavolo — è
quello in cui chiede più passaggi:

- **il proprio personaggio non ha un posto fisso**: non c'è una tab, non c'è
  una route; si arriva alla scheda attraverso un elenco;
- **la modalità combattimento è un dialog effimero**: non sopravvive a un
  refresh o al blocco dello schermo, e non ha un indirizzo;
- **il Master non ha una vista del party**: per sapere gli HP di un
  giocatore deve aprirne la scheda, e i dati possono essere vecchi (C-1);
- **il Combat System non è ancora giocabile** dai giocatori (C-3).

Cosa funziona davvero e va preservato:

| Elemento | Perché funziona |
| --- | --- |
| Codex con **inline editing** e Inspector | Modificare sul posto senza form è il paradigma giusto per il tavolo |
| `CombatMode` (contenuto) | PF con Danno/Cura, undo dei PF, tab Arsenale/Magia/Stato: è già quasi la "vista turno" ideale — è sbagliato il contenitore, non il contenuto |
| Danno che consuma prima gli HP temporanei, riposi breve/lungo | Regole 5e automatizzate dove si sbaglia più spesso |
| Ricerca globale Ctrl+K (e lente in topbar mobile) | Il modo più rapido per "chi era quel PNG?" |
| Visibilità e rivelazione dei segreti | Distinzione Master/giocatori chiara a livello di dati |
| Linguaggio diegetico italiano + Cinzel | Identità forte senza costo di leggibilità |
| Bottom bar con etichette sempre visibili | Scelta corretta per il mobile |

---

## 2. Mappa dell'attuale navigazione

```
Landing (/) ── Accedi (/login) ── [primo accesso] Cambia password
                                   │
                                   ▼  dopo il login si atterra su /home
           ┌──────────── PcCreationGate (PLAYER senza PC: wizard obbligatorio)
           ▼
AppShell  ─ desktop: sidebar 288px · mobile: topbar (☰ · logo→/party · 🔍 · avatar) + bottom bar
│
├─ PARTY ............................ tab mobile → /party
│   ├─ Il Party (/party)  [hub a tab locali: Personaggi · Borsa · Diario]
│   └─ Campi di Battaglia (/battaglie)
│        └─ (Master) /battaglie/:id/editor  → schermo intero, fuori dalla shell
│        └─ (Player) card NON cliccabili
├─ ATLANTE .......................... tab mobile → /mondo
│   ├─ Mondi & Luoghi (/mondo)  + albero dinamico in sidebar
│   └─ Missioni (/quest)
├─ CRONACHE ......................... tab mobile → /cronache
│   ├─ Cronache (/cronache)  [tab: Libro · Sessioni]
│   └─ Mappa delle Relazioni (/grafo)
├─ CODEX ............................ tab mobile → /personaggi
│   ├─ Personaggi (/personaggi)   ← qui si trova anche il PROPRIO PC
│   ├─ Fazioni · Oggetti · Bestiario
├─ IL MIO TOMO ...................... tab mobile → /area-personale
│   ├─ Area Personale [tab locali: Inventario · Obiettivi · Diario] + timeline
│   └─ Il Tomo (/home)  ← la pagina d'atterraggio, in seconda posizione
└─ GESTIONE (Master/Admin, solo sidebar/drawer)
    ├─ Commercio (segnaposto) · Sala del Master (/master) · Amministrazione (/admin)

Dettaglio universale: /entita/:id
   ├─ character → Codex (scheda) ──[pulsante]──► CombatMode (dialog a schermo intero)
   ├─ chronicle → lettura capitolo
   └─ altri tipi → pagina entità generica
```

Profondità per raggiungere la **propria scheda**: 2 livelli + 1 scelta da
elenco. Per la **modalità combattimento**: 3 livelli + 1 dialog.

---

## 3. Problemi principali, ordinati per impatto sull'esperienza di gioco

Gravità: **S1** blocca o rallenta il gioco · **S2** attrito frequente ·
**S3** attrito occasionale o di qualità.

| # | Problema | Tipo | Gravità | Evidenza |
| --- | --- | --- | --- | --- |
| U-1 | **Il proprio PC non ha un posto fisso.** Nessuna tab né route "il mio personaggio"; si passa da `/personaggi` o dall'Area Personale | Navigazione | S1 | `nav-config.ts`, §5.2 analisi |
| U-2 | **CombatMode effimera**: dialog con stato locale, nessun URL; blocco schermo/refresh → si torna alla scheda in alto | Stato/contesto | S1 | `combat-mode.tsx`, C-7 |
| U-3 | **Nessuna vista del party per il Master**, e dati non in tempo reale | Funzionale (dati) | S1 per il Master | C-1 |
| U-4 | **Combattimento a due teste**: CombatMode (scheda) e Campi di Battaglia (mappa) non si parlano; il secondo non è giocabile dai player | Funzionale | S1 se si usa la mappa / S3 altrimenti | C-3, §4.3 analisi |
| U-5 | **Navigazione per tipo di contenuto, non per momento d'uso**: durante il gioco servono 2–3 cose, il menu ne offre 15 | Architettura informativa | S2 | §2 |
| U-6 | **Tre "case"**: login → `/home`, logo → `/party`, tab Tomo → `/area-personale`. `/home` è la seconda voce del suo gruppo | Navigazione | S2 | `login-form.tsx`, `app-shell.tsx` |
| U-7 | **Collisione di nomi**: "Codex" è sia il gruppo di menu (Personaggi/Fazioni/Oggetti/Bestiario) sia il nome della scheda personaggio; "Cronache" è sia gruppo sia voce; "Il Tomo" ≠ "Il Mio Tomo" | Linguaggio | S2 | `nav-config.ts`, `character-codex.tsx` |
| U-8 | **Due inventari per il giocatore** (Scheda ≠ Area Personale) più la Borsa | Funzionale (dati) | S2 | C-8 |
| U-9 | **Stato di navigazione perso**: tab degli hub, sezione della scheda, filtri non sono nell'URL; "indietro" non riporta dov'eri | Stato/contesto | S2 | C-7 |
| U-10 | **Hero grandi in ogni pagina elenco** (8 `ListPageHero`) e banner con immagine negli hub: al tavolo il primo schermo è decorazione, il contenuto è sotto la piega | Presentazione | S2 su mobile | `home`, `party-hub`, `area-personale` |
| U-11 | **Peso delle icone** (PNG da ~400 KB) → caricamento lento su rete mobile al tavolo | Prestazioni | S2 | C-6 |
| U-12 | **Undo solo per i PF** e solo dentro CombatMode; slot, risorse, condizioni e borsa non si annullano | Prevenzione errori | S2 | `combat-mode.tsx` |
| U-13 | **Condizioni a testo libero**: "Spaventato" non spiega cosa comporta; nessun riferimento alle regole senza uscire dall'app | Funzionale | S2 | `ConditionEntry` |
| U-14 | **Nessun "adesso"**: niente sessione corrente, quest attiva in evidenza solo in `/home` | Funzionale | S2 | §5.7 analisi |
| U-15 | **Texture e immagini di sfondo residue** (`texture_boxes.webp`, `bg_party.webp`, `bg_personal.webp`, trama a lame in CombatMode, trama sulla sidebar) in contrasto con la Design Constitution v2 | Presentazione | S3 | `home/page.tsx`, `hub-shell`, `sidebar.tsx` |
| U-16 | **Gestione nascosta su mobile**: Sala del Master solo nel drawer, non nella bottom bar | Navigazione (Master) | S3 | `app-shell.tsx` |
| U-17 | **Wizard obbligatorio** per il PLAYER senza PC: blocca anche la consultazione dell'atlante | Onboarding | S3 | `pc-creation-gate.tsx` |

---

## 4. Utilizzo attuale vs ideale durante una sessione

> Simulazioni **teoriche** su smartphone, giocatore già autenticato.
> "Tocchi" = tocchi/digitazioni; "Cambi" = cambi di schermata o apertura di
> un livello a schermo intero.

### Giocatore

| Scenario | Percorso attuale | Tocchi / Cambi | Attriti | Ideale | Tocchi / Cambi |
| --- | --- | --- | --- | --- | --- |
| **G1 · "Prendi 7 danni"** (era in Missioni) | tab Codex → `/personaggi` → trova il PC → `/entita/id` → «Combattimento» → digita 7 → Danno | ~7 / 3 | Due caricamenti di pagina, scelta da elenco, dialog | tab Personaggio → «−» → 7 → conferma | 4 / 0–1 |
| **G2 · "Lancio Palla di Fuoco"** (già in CombatMode) | tab Magia → tocco sullo slot di 3° | 2 / 0 | Buono. Nessun undo dello slot | Uguale + undo | 2 / 0 |
| **G3 · "Sono Spaventato: cosa significa?"** | Condizione aggiunta a mano come testo; il significato va cercato fuori dall'app | — / esce dall'app | Nessun glossario | Chip condizione → tocco → descrizione in un foglio temporaneo | 1 / 0 |
| **G4 · "Ho competenza in Furtività?"** (fuori combattimento) | Raggiungere la scheda (vedi G1) → pannello Caratteristiche | ~4 / 2 | Il percorso verso la scheda | tab Personaggio → Abilità | 1–2 / 0 |
| **G5 · "Chi era Marek?"** | 🔍 → digita → risultato | 3+ / 1 | Buono | Uguale | 3+ / 1 |
| **G6 · Telefono bloccato a metà turno** | Riapertura → la pagina può ricaricarsi → CombatMode chiusa, scroll perso | +3 / +2 | Perdita del contesto | Si riapre dove si era (URL) | 0 / 0 |
| **G7 · "Raccolgo la pozione dalla Borsa"** | tab Party → hub → tab Borsa → oggetto → Preleva → finisce in **Area Personale**, non nella scheda | ~5 / 2 | L'oggetto non compare dove lo si cerca in combattimento | Un solo inventario del PC | ~3 / 1 |

### Master

| Scenario | Percorso attuale | Attriti | Ideale |
| --- | --- | --- | --- |
| **M1 · "Quanti PF ha il guerriero?"** | Aprire la scheda del PC (≥3 tocchi); il dato può essere vecchio fino a navigazione/refresh | Dato inaffidabile (C-1), un PC alla volta | Striscia del party sempre visibile, aggiornata in tempo reale |
| **M2 · Tenere l'iniziativa senza mappa** | Non supportato: la traccia dell'iniziativa esiste solo nell'engine del Combat System (F3 non fatta) | Si usa carta o un'altra app | Tracker leggero: ordine, turno corrente, round |
| **M3 · "Il ladro è avvelenato"** | Aprire la scheda del PC → aggiungere condizione | Rischio di sovrascrivere modifiche concorrenti del giocatore (C-2) | Applicare dalla striscia del party, il giocatore lo vede subito |
| **M4 · Rivelare un luogo** | Sala del Master → "Segreti pronti" → Rivela | Buono | Uguale, raggiungibile in 1 tocco durante la sessione |
| **M5 · Appunto veloce durante il gioco** | tab Party → hub → tab Diario → nuova nota | 4+ tocchi, contesto perso | Nota rapida sempre disponibile |

### Criteri oggettivi proposti per confrontare le soluzioni

| Criterio | Come si misura | Obiettivo |
| --- | --- | --- |
| Tocchi per le 5 azioni più frequenti (PF, slot, risorsa, condizione, consultare abilità) | Conteggio sul prototipo | ≤ 3 ciascuna, dalla vista di gioco |
| Cambi di schermata durante un turno | Conteggio | 0 per le azioni frequenti |
| Tempo per sapere "PF/CA/condizioni" | Cronometro sul prototipo | Visibili senza tocchi nella vista di gioco |
| Persistenza del contesto | Blocco schermo / refresh / indietro | Si torna esattamente allo stesso punto |
| Errori reversibili | Azioni frequenti con undo | 100% delle azioni sul personaggio |
| Informazione irrilevante nella vista di gioco | Elementi non usati in combattimento | Nessun hero/banner/navigazione di catalogo |
| Freschezza del dato condiviso | Ritardo fra modifica del giocatore e vista del Master | < 2 s |
| Peso della prima vista su mobile | DevTools, rete 4G | < 1 MB di immagini |

Sono **obiettivi**, non misure già fatte: la misura avviene sui prototipi
della Fase E e, dove possibile, in una sessione reale.

---

## 5. Prime direzioni progettuali

Tre approcci realmente diversi. Non sono ancora sviluppati: servono a
decidere la direzione.

### Direzione A — "Il personaggio al centro" (riorganizzazione)

La navigazione si riorganizza per **momento d'uso**. Per il giocatore la
prima tab diventa **il proprio personaggio** (route stabile, es. `/pg`), con
una vista compatta "da tavolo" (PF, CA, condizioni, slot, risorse, azioni)
che è l'evoluzione di CombatMode resa pagina — non più dialog — e stato
nell'URL. Il resto (atlante, codex, cronache) confluisce in una tab
**Campagna**. Il Master ha una tab **Tavolo** con la striscia del party.

- **Vantaggi**: risolve U-1, U-2, U-5, U-6, U-7, U-9 quasi interamente nel
  frontend; rischio basso; riusa `CodexProvider`, `derive.ts`, tab di CombatMode.
- **Svantaggi**: non risolve da sola U-3 (serve il realtime); cambia
  abitudini già acquisite.
- **Impatto sui dati**: nessuno, salvo il realtime per la striscia del Master.

### Direzione B — "Modalità Sessione Live" (doppia modalità)

Due modalità esplicite. **Campagna** = l'app di oggi, riordinata.
**Sessione** = una shell dedicata (route group separato, come `(battle)`)
attivata dal Master: per i giocatori mostra solo personaggio, party, quest
attiva, note rapide e ricerca; per il Master striscia del party, iniziativa
leggera, rivelazioni, note di sessione. All'uscita, la sessione diventa una
voce d'archivio già collegata a cronache e storico.

- **Vantaggi**: massima riduzione del carico cognitivo durante il gioco;
  dà finalmente un "adesso" (U-14) e un ponte naturale verso le cronache.
- **Svantaggi**: due shell da mantenere; rischio di "dove sono finito?" se il
  passaggio fra modalità non è evidente; più lavoro.
- **Impatto sui dati**: documento di sessione attiva, realtime sulle schede,
  patch granulari (C-1, C-2).

### Direzione C — "Il tavolo è la battaglia" (combattimento come perno)

Si completa il Combat System (F3) e lo si rende il cuore della sessione:
mappa, iniziativa e turni condivisi, con la scheda del personaggio come
pannello laterale della battaglia; gli HP vivono nel combattente durante lo
scontro e tornano sulla scheda alla fine.

- **Vantaggi**: valorizza il 31% del codice già scritto; esperienza ricca se
  il gruppo gioca su mappa condivisa (schermo o tablet al centro del tavolo).
- **Svantaggi**: copre solo il combattimento, non esplorazione e interazione;
  è la direzione più costosa; due fonti di verità sugli HP da riconciliare.
- **Impatto sui dati**: F3 completa + sincronizzazione scheda ↔ combattente.

### Raccomandazione preliminare

**A come fondamenta, B come evoluzione, C solo se il gruppo gioca davvero
su mappa condivisa.**

A risolve la maggior parte degli attriti S1/S2 con poco rischio, e i suoi
pezzi (vista da tavolo del PC, striscia del party) sono esattamente quelli
che servirebbero a B. B diventa sensata dopo il realtime sulle schede. C
dipende da una risposta che non posso dedurre dal codice: come giocate al
tavolo (domanda 1).

---

## 6. Problemi che probabilmente non avevi individuato

1. **Il Combat System non è raggiungibile dai giocatori.** Le card delle
   battaglie non hanno link per chi non è Master, e il campo di gioco
   (`battle-field.tsx`) non è montato da nessuna pagina. È facile non
   accorgersene testando sempre come Master.
2. **Il Master vede HP vecchi senza saperlo.** Nessun indicatore segnala che
   un dato può essere vecchio; con 60 s di staleTime e niente refetch al
   focus, una scheda tenuta aperta può restare indietro per tutta la sessione.
3. **Modifiche concorrenti che si cancellano.** Oggi è raro perché nessuno
   vede l'altro in tempo reale; diventerà frequente appena il Master potrà
   intervenire sulle schede durante la sessione (C-2). Va risolto **insieme**
   al realtime, non dopo.
4. **"Preleva dalla Borsa" porta l'oggetto in un inventario diverso da quello
   della scheda.** Il giocatore lo cercherà in combattimento e non lo troverà.
5. **Spoiler nel grafo.** I giocatori scaricano nomi ed etichette di tutte le
   relazioni, anche quelle segrete (C-4).
6. **Peso delle icone**: la sola icona del Party nella bottom bar è ~390 KB;
   al tavolo con rete mobile si sente.
7. **Il wizard obbligatorio blocca tutto**, anche la sola lettura: un nuovo
   giocatore che vuole prima leggere l'ambientazione non può.
8. **La documentazione inganna**: `ARCHITECTURE.md` descrive cartelle e
   visibilità che non esistono più. Per un redesign condotto in più sessioni
   è un rischio concreto.
9. **Circa 4.000 righe non committate** nel Combat System: prima di toccare
   la navigazione andrebbero messe al sicuro.

---

## 7. Domande necessarie per avviare la progettazione condivisa

Solo quelle da cui dipende davvero la direzione.

1. **Come giocate al tavolo?** In presenza, online o misto? Ognuno usa il
   proprio telefono, c'è un tablet/TV condiviso, o il Master proietta la
   mappa? E usate mappe a griglia per i combattimenti, o teatro della mente?
   *(Decide fra A/B e C, e la priorità di F3.)*
2. **Il Master usa l'app durante la sessione, e su quale dispositivo?**
   Laptop dietro lo schermo, tablet, telefono? *(Decide quanto investire
   nella vista Master live e il suo layout.)*
3. **Chi modifica la scheda durante il gioco?** Solo il giocatore, o anche il
   Master (danni, condizioni)? *(Decide se realtime e patch granulari sono
   indispensabili subito.)*
4. **Inventario: quale deve restare?** La scheda (`equipment`) o l'Area
   Personale (`inventory_items`)? Si possono fondere, ma serve sapere quale
   dei due i giocatori usano davvero. *(Decide una migrazione dati.)*
5. **Il Combat System va completato ora?** Oppure si congela allo stato di
   editor del Master e si dà priorità alla vista da tavolo del personaggio?
6. **Quanto contano gli spoiler fra voi?** Se il gruppo è di fiducia, C-4
   può aspettare; altrimenti va corretto presto.

---

## Registro decisioni (Fase D)

| # | Data | Decisione | Conseguenza |
| --- | --- | --- | --- |
| D-1 | 9 nov 2026 | Si gioca **in presenza, ognuno col proprio telefono, senza mappa** | Il cuore della sessione è la scheda del PG su mobile, usata a una mano |
| D-2 | 9 nov 2026 | Il Master **quasi non usa l'app in sessione** (prepara e archivia) | Niente vista Master live, niente modalità Sessione Live condivisa (direzione B scartata) |
| D-3 | 9 nov 2026 | La scheda la gestisce **il giocatore (99%)**; il Master corregge di rado | Realtime e patch granulari (C-1, C-2) non sono prerequisiti: bastano refetch al ritorno sulla pagina e salvataggi robusti |
| D-4 | 9 nov 2026 | **Campi di Battaglia tolti per ora** | Direzione C scartata; modalità di rimozione da decidere (vedi sotto) |
| D-5 | 9 nov 2026 | Direzione adottata: **A — "il personaggio al centro"** | Prossimo passo: definire la vista da tavolo del PG |

| D-6 | 9 nov 2026 | Campi di Battaglia: **eliminare il codice** (recuperabile dal commit `8c64ce5` sul branch `refactor/ux-live`) | Da eseguire come primo passo dell'implementazione, dopo il via |
| D-7 | 9 nov 2026 | La vista da tavolo deve coprire **tutto ciò che un PG può fare**: PF, incantesimi e slot, abilità/TS/bonus, risorse, condizioni, oggetti | Serve una gerarchia: sempre visibile / un tocco / approfondimento |
| D-8 | 9 nov 2026 | **Spoiler: non importa** (gruppo di fiducia) | C-4 non si corregge; le Rules possono restare permissive fra membri del party |
| D-9 | 9 nov 2026 | Inventario: **Borsa Conservante + Zaino del PG come un unico sistema**, con vista globale "Oggetti del party", trasferimenti atomici e parziali | Proposta in `docs/PROPOSTA_INVENTARIO.md`, da valutare |

| D-10 | 9 nov 2026 | **Oggetti liberi** ammessi (senza catalogo né approvazione) | `catalogId: null` |
| D-11 | 9 nov 2026 | **Tesoro del party** con trasferimenti di denaro | `purses/*`, vedi `PROPOSTA_INVENTARIO.md` §8 |
| D-12 | 9 nov 2026 | **Tutti** i membri possono spostare oggetti da qualunque zaino | Rules permissive fra membri, log con autore |

| D-13 | 9 nov 2026 | **Niente prototipo: si implementa direttamente** sul branch `refactor/ux-live` (senza push) | Struttura della vista da tavolo decisa nel codice, da verificare al tavolo |

| D-14 | 10 nov 2026 | **Undo su tutte le azioni rapide** di `/pg` (PF, slot, risorse, condizioni, dadi vita) | Una sola pila di annullamento + toast "Annulla" (U-12) |
| D-15 | 10 nov 2026 | **Condizioni: elenco 5e + personalizzate** | Le 15 condizioni standard con l'effetto consultabile in un tocco; il testo libero resta (U-13) |
| D-16 | 10 nov 2026 | **"Adesso" in `/pg`: quest attive compatte** | Nessun lavoro richiesto al Master (U-14) |
| D-17 | 10 nov 2026 | **Pulizie**: via texture/hero grandi, icone ottimizzate, Codex → `/pg` (via il dialog CombatMode), wizard del PG saltabile | U-10, U-11, U-15, U-17, doppione CombatMode |
| D-18 | 10 nov 2026 | **Dati freschi** al ritorno sulla pagina (refetch al focus), come già previsto da D-3 | Corregge §6.2 |
| D-19 | 10 nov 2026 | **Immersione maggiore ma focalizzata**: tutto ruota attorno a **chi è collegato**, cioè il proprio PG per il giocatore e il tavolo di regia per Master/Admin; bello da vedere | Precisata in D-20…D-23 |
| D-20 | 10 nov 2026 | Giocatore: il ritratto **valorizza senza rubare spazio operativo**; PF, condizioni, azioni, incantesimi e oggetti restano raggiungibili subito. Chi ha **più PG** deve sempre sapere quale sta usando | Niente hero a piena altezza in `/pg`: identità nella testata sticky |
| D-21 | 10 nov 2026 | Master/Admin: la home resta **preparazione** (D-2), ma gli strumenti di sessione devono essere **a portata dalla navigazione**, senza una seconda dashboard né duplicati | Separare "Prepara" e "In sessione" nella navigazione del Master |
| D-22 | 10 nov 2026 | **Un solo linguaggio UI/UX**: la personalizzazione attorno al PG non deve creare sezioni con aspetto o logica di navigazione diversi | Componenti condivisi (ListPageHero compatto + HubShell, Panel, Chip) |
| D-23 | 10 nov 2026 | **Dispositivi**: giocatore su telefono/tablet, Master spesso su desktop. La stessa architettura si **adatta** (layout diversi), non si limita a ridimensionarsi | Tablet: vista da tavolo a due colonne; desktop Master: pannelli affiancati |

### Stato dell'implementazione (branch `refactor/ux-live`)

| Commit | Contenuto | Criticità/problemi risolti |
| --- | --- | --- |
| `bec618f` | Rimozione del Combat System (−25.000 righe) | C-3, D-6 |
| `e826ccd` | Inventario unico: `party_items`, `purses`, `item_log`, transazioni, realtime, migrazione | C-5, C-8, U-8, D-9…D-12 |
| `4771fe6` | Vista da tavolo `/pg`, navigazione per momento d'uso, `homeFor` | U-1, U-2, U-5, U-6, U-7, U-15 (parz.), C-6 (bottom bar) |
| `ee16f69` | Sezione degli hub nell'URL (Party, Area Personale) | C-7, U-9 |
| (blocco 1) | Undo unico nel `CodexProvider` (PF, PF temporanei, slot, risorse, condizioni, ispirazione, indebolimento, riposi) con toast "Annulla"; condizioni 5e con effetti (`conditions-5e.ts`) e selettore in `/pg`; quest in corso in `/pg`; `/pg?pg=<id>` sostituisce il dialog CombatMode; wizard del PG rimandabile; refetch al focus; hub unificati (hero compatto + HubShell senza texture); icone PNG 256 px (14 → 1,3 MB) | U-10, U-11, U-12, U-13, U-14, U-15, U-17, §6.2 · D-14…D-18 |

**Da fare a mano prima del merge**: pubblicare le Rules
(`npm run deploy:rules`), lanciare `npm run migrate:inventory` (anteprima)
e poi `-- --apply`, provare `/pg` al tavolo.

Domande ancora aperte: verifica della vista da tavolo in una sessione reale;
D-19 giocatore (blocco 2) e Master/Admin (blocco 3). **Multi-campagna**:
il modello dati oggi ha **una sola campagna** (nessuna entità "campagna").
Resta un'**evoluzione futura** documentata: nessun cambio di schema ora,
e la nuova UI non deve dare per scontata la campagna unica oltre il
necessario (i PG multipli invece vanno gestiti, D-20).

### Verifica del blocco 1 (10 nov 2026)

Prove eseguite **nell'app in esecuzione** (dev server, Chrome, account
Master/Admin) su un PNG completo di prova "Prova UX (temporaneo)",
visibile solo al Master, creato apposta e da eliminare a fine verifiche.
Nessun PG reale è stato modificato.

| Area | Esito | Come |
| --- | --- | --- |
| Undo PF (danno/cura), PF temporanei, slot | ✅ | Sequenze di azioni annullate in ordine inverso fino allo stato iniziale; toast e pulsante sotto i PF |
| Undo risorse, ispirazione, indebolimento, condizioni | ✅ | Ogni azione annullata singolarmente |
| Undo riposo lungo | ✅ | Da PF 25/30, slot 2/3, risorsa 0/1: riposo → tutto pieno + voce di storico; annulla → valori ripristinati **e voce di storico rimossa** |
| Persistenza | ✅ | Ricaricamento della pagina: i valori salvati restano |
| Conflitti | ✅ | Modifica fatta in una seconda scheda → l'annullamento nella prima viene **rifiutato** ("Impossibile annullare"), la scheda mostra lo stato del server, la pila si svuota |
| Falsi conflitti (ordine chiavi Firestore) | ✅ | Annullamento dopo il giro sul server riuscito su condizioni e slot |
| Condizioni 5e + personalizzate | ✅ | Selettore (laterale su desktop, dal basso su telefono), regole visibili in scheda, chip in testata |
| Codex → `/pg?pg=<id>` | ✅ | Anche per un PNG completo (scheda riservata del Master) e per un PG di un altro utente (sola lettura verificata) |
| Quest in corso in `/pg` | ✅ | 4 quest + link "Tutte le quest in corso" |
| Party / Area Personale | ✅ | Sezioni nell'URL, layout desktop/tablet/telefono |
| Refetch al ritorno (D-18) | ✅ | Modifica in una scheda; nell'altra, all'evento `visibilitychange` i dati si aggiornano |
| Typecheck, lint, build | ✅ | Build in copia isolata (mai nella cartella del dev server) |

**Correzioni nate dalla verifica**
- L'undo controlla che i campi abbiano ancora i valori scritti dall'azione
  (rilettura dal server se non ci sono salvataggi in corso): se no, rifiuta.
  Confronto indipendente dall'ordine delle chiavi.
- Annullare un'azione che aveva aggiunto una voce di storico (riposo lungo)
  la rimuove, per id.
- Il toast "Annullato" non eredita più il pulsante "Annulla" del toast
  precedente; durata del toast con azione 5 → 8 s.
- HubShell desktop: sezioni in colonna accanto al pannello di contesto
  (prima restava un vuoto a sinistra).
- Testata sticky di `/pg` quasi opaca: i PF grandi non si leggono più sotto il nome.
- Area Personale: `bg_personal.webp` non esiste; si usa il fondo neutro.

**Non verificato (e perché)**
- **Wizard rimandabile**: serve un account PLAYER senza personaggio; non
  ne ho e non posso creare account. Verificato solo il codice.
- **Tablet e telefono reali**: provati in iframe 390/820 px. In iframe la
  barra collassata della ListPageHero compare subito (limite di
  IntersectionObserver negli iframe); a piena pagina si comporta bene.
- **Zaino in `/pg`**: dipende da `party_items`/`purses`, le cui Rules non
  sono ancora pubblicate (errore di permessi atteso).
- **Concorrenza stretta**: tra la rilettura e la scrittura dell'undo resta
  una finestra di pochi ms; i salvataggi della scheda in generale sono
  "ultimo che scrive vince" (comportamento preesistente, non peggiorato).

### Blocco 2 — D-19 giocatore (10 nov 2026)

**Fatto**
- **PG attivo unico** (D-20): `useMyCharacter()` restituisce il PG scelto
  (salvato sul dispositivo, di default il primo) e `all` con tutti i PG.
  Topbar, Area Personale, Party e `/pg` seguono lo stesso PG. Aprire un
  proprio PG con `?pg=` lo rende attivo. Nessun campo nuovo nello schema e
  nessun legame con una "campagna".
- **Identità in `/pg`** (D-20): ritratto compatto, nome e classi nella
  testata, sulla stessa riga dei PF (nessuna hero che ruba spazio). Con
  più PG, un pulsante "Cambia personaggio" accanto al nome. Se il Master
  guarda il PG di un altro, l'occhiello dice "Vista del Master".
- **Tablet e desktop** (D-23): da 768 px `/pg` passa a due colonne, PF e
  inserti a sinistra, schede e quest a destra (gli inserti si impilano).
- **Viste centrate sul PG** con **un solo schema** (D-22): le entità
  collegate al PG dalle relazioni (`usePcLinkedIds`) vanno in cima, con
  un unico badge (`PcLinkBadge`: "Il tuo PG", o il nome del personaggio
  nella vista del Master). Applicato alle quest in corso di `/pg` e
  all'Albo delle Imprese. Il Party evidenzia tutti i PG dell'utente.
- **Bug di `Button` (anche su `main`)**: nel ramo ghost/link/`asChild` i
  figli non venivano passati; quei pulsanti uscivano vuoti o invisibili
  (lente di ricerca mobile, "Scheda" in `/pg`, "Vai al Party", "Vista
  rete", "+ Risorsa"…). Corretto qui; su `main` serve un hotfix.

**Verificato nell'app**: identità e "Vista del Master"; due colonne a
1568 px e a 820 px, una colonna a 390 px; badge e ordinamento delle quest
con una relazione temporanea PNG di prova ↔ quest (poi rimossa); pulsanti
ripristinati su Party, Albo, Codex, Atlante.

**Non verificato**: selettore fra più PG e PG attivo condiviso (serve un
account con almeno due PG; l'account di prova è Master senza PG). Badge
nell'Albo per un giocatore (stesso codice di `/pg`, verificato lì).

**Rimandato, stesso schema**: Cronache ("dove compare il mio PG") e
Atlante (luoghi collegati in cima). Si fanno con `usePcLinkedIds` +
`PcLinkBadge`, senza logiche nuove.

### Blocco 3 — D-19 Master/Admin (10 nov 2026)

**Analisi dell'esistente**: `/home` era una panoramica generica con 7
"collegamenti rapidi" che duplicavano la navigazione; `/master` (Sala del
Master) già faceva preparazione: creazione, segreti pronti, compendio;
`/admin` gestisce gli account. Guardie: `RoleGate` su `/master`
(MASTER+ADMIN) e `/admin` (solo ADMIN), più le Rules (`isMaster()`
include ADMIN; `isAdmin()` solo ADMIN). `/commercio` è un segnaposto senza
dati e senza `RoleGate` (link visibile solo a Master/Admin).

**Fatto: un solo ambiente "Regia", due contesti**
- Navigazione: per MASTER/ADMIN il gruppo **Regia** sostituisce
  "Personale": *Tavolo di regia* (`/home`, sintesi e sessione),
  *Preparazione* (`/master`), Commercio, Obiettivi e diario. È la quinta
  tab della bottom bar. "Personale" resta per PLAYER e VISITOR.
- **Amministrazione** separata e solo ADMIN ("Account e ruoli"): Master e
  Admin non sono equivalenti; l'Admin vede anche Regia perché è anche
  Master per le Rules.
- **Tavolo di regia** (`/home` per Master/Admin): striscia del party
  (PF, CA, condizioni, indebolimento, "A terra"; stesso linguaggio e stesse
  soglie della vista del giocatore tramite `hpStatus`), quest in corso,
  promemoria dei segreti pronti (la rivelazione resta in Preparazione) e
  ultime modifiche. Un tocco su un PG apre `/pg?pg=` in "Vista del
  Master": è il contesto di sessione, senza una seconda dashboard.
- Rimossi i collegamenti rapidi della home (duplicavano la navigazione).
- `readyToReveal()` nel registry: unica definizione per home e
  Preparazione.
- PF massimi non impostati: stato neutro ("non impostati"), non più
  allarme rosso (vale anche per `/pg`).

**Separazione delle informazioni riservate**
- La striscia legge solo i PG del party (`usePartyCharacters`), con la
  query abilitata solo per `isMaster`, e il componente non viene montato
  per gli altri ruoli. Non legge `private/master` (note, segreti, schede
  riservate degli NPC).
- L'autorità resta nelle Rules: `entities` non pubblici e `private/*` sono
  leggibili solo da `isMaster()`. La UI non sostituisce i controlli.
- Promemoria dei segreti: calcolato su `useAllEntities`, che per i non
  Master filtra già per visibilità; il pannello è comunque montato solo
  per il Master.

**Verificato nell'app (account Admin)**: Tavolo di regia a 1568, 820 e
390 px; bottom bar con "Regia" attiva su `/home` e `/master`; sidebar con
Regia e Amministrazione; tocco sulla striscia → `/pg?pg=` in "Vista del
Master".

**Non verificato**: la vista di un **MASTER non Admin** e di
PLAYER/VISITOR su `/home` (serve un account per ruolo). Verificato nel
codice: gruppi filtrati per ruolo, `RoleGate` e query abilitate solo per
`isMaster`.

### Test ancora aperti (non considerarli verificati)

| Test | Perché è aperto | Cosa serve |
| --- | --- | --- |
| Wizard rimandabile | Nessun account PLAYER senza PG | Un account di prova PLAYER |
| Cambio fra più PG / PG attivo condiviso | Nessun account con ≥ 2 PG | Un PLAYER con due PG |
| Viste per ruolo (MASTER non Admin, PLAYER, VISITOR) | Si è provato solo con un Admin | Un account per ruolo |
| Dispositivi fisici | Prove in iframe 390/820 px | Telefono e tablet reali al tavolo |
| `party_items` / `purses` / `item_log` | Regole non pubblicate (vedi sotto) | Pubblicazione delle Rules |

### Permessi di `party_items`, `purses`, `item_log` (proposta)

Non sono policy RLS ma **Firestore Security Rules**, pubblicate per tutto
il progetto Firebase (condiviso da `main` in produzione e da questo
branch). L'errore "Missing or insufficient permissions" nasce dal fatto
che le regole delle tre collezioni esistono solo nel `firestore.rules`
locale: la versione pubblicata è precedente e le nega per default.

**Attenzione**: il `firestore.rules` di questo branch **non contiene più**
le regole del Combat System (`battles` e sottocollezioni,
`battle_templates`), che `main` usa ancora. Pubblicarlo ora
**romperebbe le battaglie in produzione**.

Correzione proposta (da decidere, nulla è stato pubblicato):
1. Aggiungere temporaneamente a `firestore.rules` di questo branch, nella
   sezione LEGACY, i blocchi `battles` e `battle_templates` presi da
   `main` (come già fatto per `bag_items`/`inventory_items`).
2. Pubblicare con `npm run deploy:rules` e verificare `/pg` (zaino) e il
   Party (oggetti e tesoro).
3. Togliere i blocchi legacy dopo il merge e la migrazione
   (`npm run migrate:inventory`, prima in anteprima).
Le regole delle nuove collezioni in sé sono coerenti con D-10…D-12:
lettura a ogni utente autenticato, scrittura ai contributor (non
VISITOR) con validazione di quantità, monete e collocazione; cancellazione
delle borse e modifica del log solo al Master.

### GateGuard (analisi, nessuna modifica)

Hook: `~/.claude/plugins/cache/ecc/ecc/2.2.1/scripts/hooks/gateguard-fact-force.js`
(`pre:edit-write` e `pre:bash`). Controlli ridondanti osservati:
1. **Primo tocco di un file** nello scratchpad di sessione
   (`C:/Users/gcerr/AppData/Local/Temp/claude/**`): script di verifica e
   copie temporanee, dove "chi importa questo file" non ha senso.
2. La dichiarazione richiesta va in un turno separato anche quando è già
   scritta nello stesso messaggio della modifica (doppio passaggio per
   ogni nuovo file).
3. Comandi su `scratchpad\build-copy` classificati come distruttivi.

Proposta mirata: `GATEGUARD_EXEMPT_GLOBS="C:/Users/gcerr/AppData/Local/Temp/claude/**"`
(glob assoluto, supportato dal hook): esenta **solo** il primo tocco
Edit/Write nello scratchpad; i controlli su `src/`, `docs/` e quelli sui
comandi distruttivi restano attivi. Per il punto 3, aggiornare la copia
di build con `robocopy /MIR` invece di cancellarla e ricrearla.

---

## Prossimi passi proposti (dopo il confronto)

1. Mettere al sicuro il working tree (commit) — lo faccio solo se me lo chiedi.
2. **Fase B**: simulazioni dettagliate dei 3–4 scenari più rilevanti per il
   vostro modo di giocare (dopo le risposte alla domanda 1).
3. **Fase C**: sviluppo completo delle direzioni scelte, con schizzi delle
   schermate chiave.
4. **Fase E**: prototipo navigabile della vista da tavolo del personaggio,
   isolato dall'app (route separata non collegata o pagina di prototipo).
