// READ-ONLY: statistiche del grafo per l'audit della mappa.
import { config } from "dotenv";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { extractMentionIds } from "../../src/components/shared/rich-text-utils";
config({ path: ".env.local" });
const app = getApps()[0] ?? initializeApp({ credential: cert({ projectId: process.env.FIREBASE_ADMIN_PROJECT_ID!, clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL!, privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY!.replace(/\\n/g, "\n") }) });
const db = getFirestore(app);
(async () => {
  const [ents, rels, items] = await Promise.all([db.collection("entities").get(), db.collection("relations").get(), db.collection("party_items").get()]);
  const byType: Record<string, number> = {}; const vis: Record<string, number> = {};
  const ids = new Set<string>(); let withImg = 0, withParent = 0, unlock = 0, mentions = 0, mentionDangling = 0;
  const eventsWithOrder: string[] = [];
  ents.docs.forEach(d => ids.add(d.id));
  ents.docs.forEach(d => { const e = d.data(); byType[e.type] = (byType[e.type] ?? 0) + 1; vis[e.visibility] = (vis[e.visibility] ?? 0) + 1;
    if (e.imageUrl) withImg++; if (e.parentId) withParent++; if (e.unlockAfterId) unlock++;
    const m = extractMentionIds(e.description); mentions += m.length; mentionDangling += m.filter(x => !ids.has(x)).length;
    if (e.type === "event" && e.fields?.eventOrder !== undefined && e.fields?.eventOrder !== "") eventsWithOrder.push(String(e.fields.eventOrder)); });
  const labels: Record<string, number> = {}; const pairs: Record<string, number> = {}; let dangling = 0, selfLoop = 0; const dupKey = new Map<string, number>();
  rels.docs.forEach(d => { const r = d.data(); labels[r.label || "(vuota)"] = (labels[r.label || "(vuota)"] ?? 0) + 1; pairs[`${r.aType}->${r.bType}`] = (pairs[`${r.aType}->${r.bType}`] ?? 0) + 1;
    if (!ids.has(r.aId) || !ids.has(r.bId)) dangling++; if (r.aId === r.bId) selfLoop++;
    const k = [r.aId, r.bId].sort().join("|"); dupKey.set(k, (dupKey.get(k) ?? 0) + 1); });
  const pcItems = items.docs.filter(d => d.data().location === "PC" && d.data().catalogId).length;
  console.log({ entities: ents.size, byType, vis, withImg, withParent, unlock, mentions, mentionDangling, eventsWithOrder: eventsWithOrder.length, relations: rels.size, dangling, selfLoop, duplicatePairs: [...dupKey.values()].filter(v => v > 1).length, partyItems: items.size, pcItemsWithCatalog: pcItems });
  console.log("LABELS", Object.entries(labels).sort((a, b) => b[1] - a[1]));
  console.log("PAIRS", Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, 25));
  process.exit(0);
})();
