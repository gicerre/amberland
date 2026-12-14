/**
 * Prepara i dati esistenti al registro delle Cronache (docs/CRONACHE.md).
 *
 *   npm run migrate:chronicles            → ANTEPRIMA: legge e stampa, non scrive nulla
 *   npm run migrate:chronicles -- --apply → scrive
 *
 * Scrive solo campi nuovi, mai testi:
 *   - card pubblica dei PG: `createdAt` e `milestones`, perché gli altri
 *     giocatori non possono leggerli dalla scheda privata;
 *   - pagine del libro: `pageOrder`, per fissare l'ordine attuale.
 * Si può ripetere: ciò che è già a posto viene saltato.
 *
 * Va applicato subito prima del merge su main: il salvataggio di un PG dalla
 * vecchia versione riscrive la card per intero e toglierebbe questi campi.
 */
import { config } from "dotenv";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

import { hasOrder, pagePositions } from "../src/features/chronicles/order";
import { readMilestones } from "../src/features/entities/milestones";
import type { Entity } from "../src/types/entities";

config({ path: ".env.local" });
config();

const APPLY = process.argv.includes("--apply");

const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");

if (!projectId || !clientEmail || !privateKey) {
  console.error("\n✖ Credenziali FIREBASE_ADMIN_* mancanti in .env.local\n");
  process.exit(1);
}

const app =
  getApps()[0] ??
  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
const db = getFirestore(app);

async function main() {
  console.log(
    `\n▶ Registro delle Cronache — ${APPLY ? "SCRITTURA" : "ANTEPRIMA (nessuna scrittura)"}\n`
  );
  const snapshot = await db.collection("entities").get();
  const entities = snapshot.docs.map(
    (document) => ({ id: document.id, ...document.data() }) as unknown as Entity
  );
  const batch = db.batch();
  let writes = 0;

  const pages = entities.filter((entity) => entity.type === "chronicle");
  const positions = pagePositions(pages);
  const unplaced = pages.filter((page) => !hasOrder(page));
  for (const page of unplaced) {
    batch.update(db.collection("entities").doc(page.id), {
      pageOrder: positions.get(page.id)!,
    });
    writes += 1;
  }
  console.log(`Pagine da posizionare: ${unplaced.length} su ${pages.length}`);
  [...pages]
    .sort((a, b) => positions.get(a.id)! - positions.get(b.id)!)
    .forEach((page, index) => console.log(`  ${index + 1}. ${page.name}`));

  const pcs = entities.filter((entity) => entity.fields?.kind === "PC");
  console.log(`\nPersonaggi giocanti: ${pcs.length}`);
  for (const pc of pcs) {
    const reference = db.doc(`entities/${pc.id}/public/card`);
    const card = await reference.get();
    const ready = card.exists && card.data()?.createdAt && card.data()?.milestones;
    const milestones = readMilestones(pc);
    console.log(
      `  • ${pc.name}: ${
        !card.exists
          ? "senza card pubblica, saltato"
          : ready
            ? "già a posto"
            : `${Object.keys(milestones).length} avvenimenti ricostruiti`
      }`
    );
    if (!card.exists || ready) continue;
    batch.set(reference, { createdAt: pc.createdAt, milestones }, { merge: true });
    writes += 1;
  }

  if (!APPLY) {
    console.log(
      `\nDocumenti da aggiornare: ${writes}. Per scrivere: npm run migrate:chronicles -- --apply\n`
    );
    return;
  }
  await batch.commit();
  console.log(`\n✔ Aggiornati ${writes} documenti.\n`);
}

main().catch((error) => {
  console.error("\n✖ Migrazione interrotta:", error, "\n");
  process.exit(1);
});
