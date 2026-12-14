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
| Chi li cambia | Master e Admin, sul foglio | chi può modificare la scheda o la nota, da lì **o dal foglio** |
| Posizione | `pageOrder` | l'istante in cui la cosa è accaduta, o il posto scelto dal Master |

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
| Eliminazione di una voce o nota | i suoi capitoli spariscono; dal cestino si recuperano |

**Fuori dal libro:** monete, scambi fra zaini, consumi, punti ferita, obiettivi
personali, note e segreti del Master, schede riservate, note automatiche delle
missioni (ripetono gli avvenimenti).

## Dati

**Avvenimenti — `fields.milestones`** (`entities/milestones.ts`). Mappa
`{id: {kind, at, from, to}}` sul documento della voce. La scrive
`entityService.update`, unico punto da cui passano tutte le modifiche, nella
stessa transazione che cambia lo stato, confrontando con il documento reale.
Sta dentro `fields` perché è la sola parte delle missioni che le Rules lasciano
scrivere ai giocatori. Per le voci precedenti gli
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

**Posti scelti — `settings/tome`**, `{positions: {chiave: millisecondi}}`. Solo
le registrazioni spostate a mano; la scheda non cambia. Chi gioca legge il
documento intero: vi compaiono identificativi, mai nomi o testi. Gli avvenimenti
successivi di una voce non la precedono mai, a meno che non siano stati spostati
anche loro.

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

**Scrittura delle pagine.** Solo Master e Admin, sul foglio, una pagina alla volta: in fondo
o fra due fogli qualsiasi. Ogni pagina si modifica, si sposta scegliendo il
nuovo punto, si mostra o nasconde, si elimina. Le nuove nascono nascoste.

**Riordino.** Solo Master e Admin. «Riordina», o «Sposta» dal menu di una voce,
apre il libro in un elenco (`order-panel.tsx`): si prende una riga e si sceglie
fra quali altre due metterla, anche dentro un capitolo. Chiuso l'elenco, il posto
si può scegliere sul libro, pure a metà foglio. Una voce porta con sé il suo
seguito se le sta già accanto; la spunta permette di cambiare. Si annulla
dall'avviso, e «Rimetti nel suo posto originale» toglie il posto scelto.

**Firme.** Il libro appartiene al mondo: nessun nome di account vi compare, né
nei fogli né nell'esportazione, nella ricerca, nella cronologia o nel cestino.
Una nota è firmata solo da chi vive nel mondo (`noteSigner` in `book.ts`): il
personaggio o la creatura citati nel titolo («Nota di Symlick: …», «Lettere di
Gaspar: …»), altrimenti il personaggio di chi l'ha scritta. Ogni altra nota non
ha firma. Nel Diario di Campagna l'autore si vede ancora.

**Collegamenti nell'esportazione.** I legami, le citazioni «@» e i titoli dei
seguiti rimandano alla pagina che presenta la voce (`targetsOf` in
`export/model.ts`); se non è nel documento, alla prima che ne parla, altrimenti
restano testo. In fondo, l'«Indice dei nomi» (`namesOf`) elenca ogni voce una
volta sola, per gruppi: party, personaggi, bestiario, luoghi, eventi, missioni,
oggetti, fazioni, sessioni, note. Vale per PDF, Word ed EPUB; nella stampa i
nomi non sono colorati.

**Collegamenti delle pagine a mano.** A margine, per tipo, con etichetta
facoltativa; una `@menzione` li aggiunge da sola.

**Modifica dal libro.** Le registrazioni si modificano sul posto e il modulo
dice sempre che cosa si sta cambiando: la scheda originale (vale in tutta
l'app), la nota del Diario, oppure il solo testo del libro. Permessi uguali al
resto dell'app: il Master tutto; chi gioca il proprio PG, le proprie note e
l'avanzamento delle missioni.

**Ricerca e indice** (`search.ts`, `companion.tsx`). Tutto il testo, senza badare
ad accenti e maiuscole; "fra virgolette" cerca la frase. Filtri per tipo,
origine e data di modifica. Il risultato apre il punto esatto, evidenziato
(`locate.ts`, CSS Custom Highlight API). L'indice si compila da sé.

**Capitoli e sezioni** (`sheets.ts`, `chapters-data.ts`). Li apre il Master. Un
capitolo è un titolo con una posizione e un elenco di pagine: scioglierlo non
tocca le pagine.

**Segni di chi legge** (`reader.ts`). Segnalibri, preferiti, note a margine e
ultima pagina letta sono personali: `personal_areas/{uid}.tome`, o il browser
per chi è in visita.

**Modalità lettura.** `/cronache?lettura=1`: un foglio alla volta, dal punto in
cui si era rimasti; frecce per voltare, testo ingrandibile.

## Salvataggi, versioni, cestino

Codice in `features/versions` e `features/trash`.

- **Fusione per campo.** Ogni modulo manda solo i campi cambiati e la base da
  cui è partito. Se nel frattempo qualcun altro ha cambiato *lo stesso* campo,
  una finestra mostra le due versioni e chiede quale tenere; campi diversi si
  sommano. Le azioni rapide (stato, visibilità) non chiedono. La scheda del
  personaggio (`/pg`) salva invece senza confronto: vale l'ultimo.
- **`versions`**: una copia prima di ogni modifica, con chi, quando e da dove. Si
  confrontano e si ripristinano dal menu della voce. Le Rules vietano di
  cambiarle. La cronologia comincia dalla pubblicazione di questa versione.
- **`trash`**: ciò che si elimina ci finisce con i suoi legami e torna con lo
  stesso id.

Le due collezioni e `tome_chapters` richiedono le **Rules nuove**: senza, ogni
salvataggio fallisce, perché la copia di versione sta nella stessa transazione.

## Esportazione e stampa

Codice in `chronicles/export`. Un solo modello (`composeBook`) alimenta PDF
(`pdfmake`), Word (`docx`), EPUB (`fflate`) e stampa (PDF su fondo bianco).
Tutto il libro, alcuni capitoli o pagine scelte, con indice, numeri di pagina e
immagini. Il nascosto è escluso finché il Master non lo include. Le librerie si
caricano solo all'uso.

- Le immagini si scaricano da Cloudinary e si riducono a 1000 px.
- I caratteri in `public/fonts` (licenza OFL) sono incorporati; i simboli che
  non contengono vengono tolti (`glyphs.ts`).
- Word calcola i numeri dell'indice all'apertura: chiede conferma, è normale.

## Aspetto

Eccezione autorizzata alla Design Constitution (che vieta texture e
capilettera), valida **solo** per i fogli di questa sezione: carta antica con
grana discreta, Caudex, capolettera, rubrica in rosso scuro, numeri in cifre come nell'indice.
Stili in `src/features/chronicles/tome.css`, tutti sotto `.tome`.

I capitoli nati dal mondo hanno titoletto, nome e un'impaginazione per tipo:
ritratto a lato con i tratti (personaggi, creature), veduta in apertura (luoghi,
eventi), figura al centro (oggetti, fazioni), obiettivi e ricompense in elenco
(missioni), biglietto firmato (note).
