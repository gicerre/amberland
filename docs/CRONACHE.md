# Cronache — il tomo del mondo

Revisione del 14 dic 2026. Sostituisce l'impostazione precedente (indice di
capitoli con categorie, archi, calendario e raggruppamenti).

## Principio

Le Cronache sono **un libro**: una sola sequenza di pagine che raccoglie ciò
che si scrive a mano e ciò che il mondo dichiara da sé. L'interfaccia non
impone anni, periodi o timeline e non mostra date.

Due materiali, mai mescolati:

| | Pagine scritte a mano | Capitoli nati dal mondo |
| --- | --- | --- |
| Dove vivono | documenti `type: "chronicle"` | **da nessuna parte**: si leggono dalla fonte |
| Chi li cambia | Master e Admin, sul foglio | chi modifica la scheda o la nota |
| Posizione | `pageOrder` | l'istante in cui la cosa è accaduta |

Il libro è una **vista** (`buildBook` in `book.ts`). Non esiste una copia dei
dati: cambiata una descrizione, cambia il testo nel punto in cui è scritto,
senza pagine nuove né doppioni. Nessun automatismo scrive sulle pagine a mano.

## Cosa entra nel libro

| Fonte | Capitolo | Avvenimenti successivi |
| --- | --- | --- |
| `world` `region` `city` `location` | Regione / Città / Luogo scoperto | – |
| `faction` | Fazione incontrata | – |
| `character` (PNG) | Personaggio incontrato | stato, party, voci dello storico |
| `character` (PG), dalla card pubblica | Protagonista | stato, party, livello |
| `quest` | Missione ricevuta | accettata, iniziata, compiuta, fallita, riaperta, segreta |
| `creature` | Creatura incontrata | avvistata, viva, sconfitta |
| `event` | Evento del mondo | annunciato, in corso, concluso |
| `item` | Oggetto conosciuto, o trovato | ogni ritrovamento successivo |
| oggetti liberi (`item_log`) | Oggetto trovato | – |
| `notes` | Dal diario di campagna | – |

Operazioni e loro effetto:

| Operazione | Nel libro |
| --- | --- |
| Creazione di una voce | capitolo nuovo |
| Rivelazione ai giocatori | il capitolo si colloca nel momento della scoperta |
| Modifica di testi, immagini, campi, legami | stesso capitolo, aggiornato |
| Cambio di stato, party, livello | capitolo nuovo |
| Ritorno allo stato di prima entro 10 minuti | annulla l'avvenimento: era una correzione |
| Oggetto aggiunto a Borsa o zaino | capitolo nuovo; entro 24 ore dalla creazione della scheda è lo stesso capitolo |
| Eliminazione di una voce o nota | i suoi capitoli spariscono |

**Fuori dal libro:** monete, scambi fra zaini, consumi, punti ferita, obiettivi
personali, note e segreti del Master, schede riservate, note automatiche delle
missioni (ripetono gli avvenimenti).

## Dati

**Avvenimenti — `fields.milestones`** (`entities/milestones.ts`). Mappa
`{id: {kind, at, from, to}}` sul documento della voce. La scrive
`entityService.update`, unico punto da cui passano tutte le modifiche, nella
stessa transazione che cambia lo stato, confrontando con il documento reale.
Sta dentro `fields` perché è la sola parte delle missioni che le Rules lasciano
scrivere ai giocatori: **le Rules non cambiano**. Per le voci precedenti gli
avvenimenti si ricostruiscono da `startedAt`/`completedAt` e dallo storico; i
passaggi di cui non si conosce l'esito restano fuori.

**PG.** La scheda è privata: il libro usa la card pubblica, che riceve
`createdAt` e `milestones`. Lo storico di un PG lo vede solo il Master.

**Ritrovamenti.** `item_log` (azione `ACQUIRE`, con `itemId` e `catalogId`) e,
per il passato, `bag_log` (azione `ADD`).

**Pagine — `pageOrder`**, in millisecondi, sullo stesso asse degli avvenimenti.
In fondo = adesso; fra due fogli = il punto a metà. Le altre pagine non vengono
toccate. Le pagine precedenti tengono l'ordine ereditato finché la prima
scrittura, o la migrazione, non lo fissa.

**Migrazione.** `npm run migrate:chronicles` (anteprima; `-- --apply` per
scrivere) completa le card dei PG e fissa l'ordine delle pagine. Va applicata
subito prima del merge: la versione vecchia riscrive le card per intero. Senza,
gli altri giocatori vedono i PG all'inizio del libro.

I documenti `settings/calendar`, `settings/chronicles`, `chronicle_log` e i
vecchi campi delle pagine restano nel database ma non vengono letti.

## Comportamento

**Lettura.** Si apre sull'ultimo foglio e scorrendo si va a ritroso.
`/cronache?pagina=<id>` apre alla pagina o al capitolo di quella voce. I
capitoli lunghi hanno un foglio proprio, i brevi lo condividono.

**Visibilità.** Ognuno legge ciò che le Rules gli lasciano leggere; numeri di
pagina e legami sono calcolati su quello, così nulla di nascosto trapela. Il
Master vede anche le voci nascoste, segnalate.

**Scrittura.** Solo Master e Admin, sul foglio, una pagina alla volta: in fondo
o fra due fogli qualsiasi. Ogni pagina si modifica, si sposta scegliendo il
nuovo punto, si mostra o nasconde, si elimina. Le nuove nascono nascoste.

**Collegamenti delle pagine a mano.** A margine, per tipo, con etichetta
facoltativa; una `@menzione` li aggiunge da sola.

## Aspetto

Eccezione autorizzata alla Design Constitution (che vieta texture e
capilettera), valida **solo** per i fogli di questa sezione: carta antica con
grana discreta, Caudex, capolettera, rubrica in rosso scuro, numeri romani.
Stili in `src/features/chronicles/tome.css`, tutti sotto `.tome`.

I capitoli nati dal mondo hanno titoletto, nome e un'impaginazione per tipo:
ritratto a lato con i tratti (personaggi, creature), veduta in apertura (luoghi,
eventi), figura al centro (oggetti, fazioni), obiettivi e ricompense in elenco
(missioni), biglietto firmato (note).
