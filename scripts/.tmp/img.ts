import { config } from "dotenv"; import { cert, getApps, initializeApp } from "firebase-admin/app"; import { getFirestore } from "firebase-admin/firestore";
config({ path: ".env.local" });
const app = getApps()[0] ?? initializeApp({ credential: cert({ projectId: process.env.FIREBASE_ADMIN_PROJECT_ID!, clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL!, privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY!.replace(/\\n/g, "\n") }) });
(async () => { const s = await getFirestore(app).collection("entities").get(); const hosts: Record<string, number> = {}; let sample = "";
s.docs.forEach(d => { const u = d.data().imageUrl as string; if (!u) return; try { const h = u.startsWith("/") ? "local" : new URL(u).host; hosts[h] = (hosts[h] ?? 0) + 1; if (!sample && h.includes("cloudinary")) sample = u; } catch { hosts["bad"] = (hosts["bad"] ?? 0) + 1; } });
console.log(hosts, sample.replace(/\/v\d+\/.*/, "/v…")); process.exit(0); })();
