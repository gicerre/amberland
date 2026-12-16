// READ-ONLY: esegue il motore della mappa sui dati reali.
import { config } from "dotenv"; import { cert, getApps, initializeApp } from "firebase-admin/app"; import { getFirestore } from "firebase-admin/firestore";
import { buildGraph } from "../../src/features/graph/model/build";
import { runAnalysis, toRequest } from "../../src/features/graph/engine/analyze";
config({ path: ".env.local" });
const app = getApps()[0] ?? initializeApp({ credential: cert({ projectId: process.env.FIREBASE_ADMIN_PROJECT_ID!, clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL!, privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY!.replace(/\\n/g, "\n") }) });
(async () => { const db = getFirestore(app);
  const [e, r, p] = await Promise.all([db.collection("entities").get(), db.collection("relations").get(), db.collection("party_items").get()]);
  const entities = e.docs.map(d => ({ id: d.id, ...d.data() })) as any[]; const relations = r.docs.map(d => ({ id: d.id, ...d.data() })) as any[]; const partyItems = p.docs.map(d => ({ id: d.id, ...d.data() })) as any[];
  const model = buildGraph({ entities, relations, partyItems });
  const fam: Record<string, number> = {}; model.edges.forEach(x => fam[x.family] = (fam[x.family] ?? 0) + 1);
  const a = runAnalysis(toRequest(model, true));
  console.log("families", fam); console.log("stats", a.stats, "modularity", a.modularity.toFixed(3), "ms", a.durationMs);
  console.log("communities", a.communities.map(c => `${c.label}(${c.memberIds.length}, d=${c.density.toFixed(2)})`).join(" | "));
  const byCat: Record<string, number> = {}; a.insights.forEach(i => byCat[i.category] = (byCat[i.category] ?? 0) + 1); console.log("insights", a.insights.length, byCat);
  for (const i of a.insights.slice(0, 45)) console.log(`[${i.priority}] ${i.category}/${i.certainty}: ${i.title} — ${i.detail.slice(0, 110)}`);
  console.log("SUGGESTIONS", a.suggestions.length);
  for (const s of a.suggestions.slice(0, 25)) console.log(`  ${s.level} ${s.confidence.toFixed(2)} ${s.basis}: ${model.nodeById.get(s.fromId)!.name} -[${s.label}]-> ${model.nodeById.get(s.toId)!.name} | ${s.evidence[0]?.slice(0, 120)}`);
  process.exit(0); })();
