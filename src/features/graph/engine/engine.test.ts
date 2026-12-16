/**
 * Test del motore della Mappa delle Relazioni (node:test, nessuna
 * dipendenza): `npm run test:graph`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Entity, EntityType, Relation } from "@/types/entities";
import type { PartyItem } from "@/types/items";

import { buildGraph } from "../model/build";
import { readLabel } from "../model/families";
import { runAnalysis, toRequest } from "./analyze";
import { detectCommunities } from "./communities";
import { articulationPoints, betweenness, components, pageRank } from "./metrics";
import { alternativePaths, neighborhood, shortestPath } from "./paths";
import { buildSuggestions, fold } from "./suggestions";

let seq = 0;
function entity(type: EntityType, name: string, extra: Partial<Entity> = {}): Entity {
  seq++;
  return {
    id: extra.id ?? `${type}-${seq}`,
    type,
    name,
    description: "",
    imageUrl: "",
    gallery: [],
    tags: [],
    visibility: "PUBLIC",
    unlockAfterId: null,
    parentId: null,
    fields: {},
    createdAt: null,
    updatedAt: null,
    ...extra,
  };
}

function relation(a: Pick<Entity, "id">, b: Pick<Entity, "id">, label = ""): Relation {
  seq++;
  return {
    id: `rel-${seq}`,
    aId: a.id,
    aType: "character",
    aName: "",
    bId: b.id,
    bType: "character",
    bName: "",
    label,
    createdAt: null,
    updatedAt: null,
  };
}

describe("famiglie di relazione", () => {
  it("riconosce le etichette reali del portale", () => {
    assert.equal(readLabel("Vive a").family, "place");
    assert.equal(readLabel("Capo Mano Arancione").family, "membership");
    assert.equal(readLabel("Ostile li ritiene colpevoli").family, "conflict");
    assert.equal(readLabel("ex amanti e amici").family, "personal");
    assert.equal(readLabel("Probabile Nostra Alleata").family, "alliance");
    assert.equal(readLabel("Possiede").family, "possession");
    assert.equal(readLabel("ingaggio").family, "involvement");
    assert.equal(readLabel("").family, "generic");
    assert.equal(readLabel("Collegato a").family, "generic");
    assert.equal(readLabel("nave grigia").family, "generic");
  });
  it("distingue i legami passati", () => {
    assert.equal(readLabel("Ex membro").past, true);
    assert.equal(readLabel("Ex vice governatore vyones").past, true);
    assert.equal(readLabel("passato da qua").past, false);
    assert.equal(readLabel("Membro").past, false);
  });
});

describe("costruzione del grafo", () => {
  const world = entity("world", "Amber");
  const region = entity("region", "Valle", { parentId: world.id });
  const city = entity("city", "Vyones", { parentId: region.id });
  const orphan = entity("location", "Rovina", { parentId: "missing" });
  const hero = entity("character", "Lyra", {
    description: {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "mention", attrs: { id: city.id, label: "Vyones" } }] },
      ],
    },
  });
  const sword = entity("item", "Spada d'aurora");
  const secret = entity("faction", "Ordine", { visibility: "MASTER_ONLY" });
  const relations = [relation(hero, secret, "Membro di"), relation(hero, sword, "")];
  const items = [
    {
      id: "pi1",
      location: "PC",
      characterId: hero.id,
      catalogId: sword.id,
      equipped: true,
      createdAt: null,
    } as unknown as PartyItem,
  ];

  it("include gerarchia, citazioni, possesso e relazioni", () => {
    const model = buildGraph({
      entities: [world, region, city, orphan, hero, sword, secret],
      relations,
      partyItems: items,
    });
    const sources = model.edges.map((edge) => edge.source).sort();
    assert.deepEqual(sources, [
      "hierarchy", "hierarchy", "mention", "possession", "relation", "relation",
    ]);
    const unlabeled = model.edges.find((edge) => edge.source === "relation" && !edge.label)!;
    assert.equal(unlabeled.directed, false);
    const labeled = model.edges.find((edge) => edge.label === "Membro di")!;
    assert.equal(labeled.directed, true);
    assert.equal(labeled.from, hero.id);
    assert.deepEqual(model.diagnostics.danglingParents, [orphan.id]);
    assert.equal(model.nodeById.get(secret.id)!.hidden, true);
  });

  it("scarta i legami verso voci non leggibili (nessun segreto trapela)", () => {
    const model = buildGraph({ entities: [world, region, city, hero, sword], relations });
    assert.equal(
      model.edges.some((edge) => edge.to === secret.id || edge.from === secret.id),
      false
    );
    assert.equal(model.nodes.length, 5);
    assert.equal(model.diagnostics.danglingRelations.length, 1);
  });
});

/** Due triangoli uniti da un ponte: 0-1-2 / 3-4-5, ponte 2–3. */
function barbell() {
  const nodes = Array.from({ length: 6 }, (_, i) =>
    entity("character", `P${i}`, { id: `n${i}` })
  );
  const pairs = [[0, 1], [1, 2], [0, 2], [3, 4], [4, 5], [3, 5], [2, 3]];
  const relations = pairs.map(([a, b]) => relation(nodes[a], nodes[b], "Alleato di"));
  return { nodes, relations, model: buildGraph({ entities: nodes, relations }) };
}

describe("metriche", () => {
  const { nodes, relations, model } = barbell();
  it("PageRank somma a 1", () => {
    const rank = pageRank(model);
    assert.ok(Math.abs(rank.reduce((a, b) => a + b, 0) - 1) < 1e-6);
  });
  it("betweenness massima sui nodi ponte", () => {
    const { values } = betweenness(model);
    // 2 e 3 stanno su 9 percorsi minimi su 10 coppie (n=6 → norm 10)… 6/10.
    assert.ok(Math.abs(values[2] - 0.6) < 1e-9, String(values[2]));
    assert.ok(Math.abs(values[3] - 0.6) < 1e-9);
    assert.equal(values[0], 0);
  });
  it("punti di articolazione", () => {
    assert.deepEqual([...articulationPoints(model)].sort(), [2, 3]);
  });
  it("componenti", () => {
    const extra = buildGraph({
      entities: [...nodes, entity("item", "Solo", { id: "solo" })],
      relations,
    });
    assert.deepEqual(components(extra).sizes, [6, 1]);
  });
  it("Louvain separa i due triangoli", () => {
    const { of, members } = detectCommunities(model);
    assert.equal(members.length, 2);
    assert.equal(of[0], of[1]);
    assert.equal(of[1], of[2]);
    assert.equal(of[3], of[4]);
    assert.notEqual(of[0], of[3]);
  });
});

describe("percorsi", () => {
  const { model } = barbell();
  it("percorso più breve", () => {
    assert.deepEqual(shortestPath(model, "n0", "n5"), ["n0", "n2", "n3", "n5"]);
  });
  it("percorsi alternativi distinti", () => {
    const paths = alternativePaths(model, "n0", "n5", 3);
    assert.ok(paths.length >= 1);
    assert.equal(new Set(paths.map((path) => path.join())).size, paths.length);
  });
  it("vicinato per profondità", () => {
    assert.deepEqual([...neighborhood(model, ["n0"], 1).keys()].sort(), ["n0", "n1", "n2"]);
    assert.equal(neighborhood(model, ["n0"], 3).size, 6);
  });
});

describe("suggerimenti", () => {
  it("un nome scritto nel testo diventa un suggerimento con prova", () => {
    const city = entity("city", "Perigon");
    const npc = entity("character", "Gaspar", { description: "È partito per Perigon all'alba." });
    const [suggestion] = buildSuggestions(buildGraph({ entities: [city, npc], relations: [] }));
    assert.equal(suggestion.basis, "name-in-text");
    assert.equal(suggestion.fromId, npc.id);
    assert.equal(suggestion.label, "Si trova a");
    assert.match(suggestion.evidence[0], /Perigon/);
  });
  it("niente suggerimento se la relazione esiste già", () => {
    const city = entity("city", "Perigon");
    const npc = entity("character", "Gaspar", { description: "Va a Perigon." });
    const model = buildGraph({ entities: [city, npc], relations: [relation(npc, city, "Vive a")] });
    assert.equal(buildSuggestions(model).length, 0);
  });
  it("ignora nomi comuni di una parola", () => {
    const place = entity("location", "Porto");
    const npc = entity("character", "Ilse", { description: "Lavora al porto." });
    assert.equal(buildSuggestions(buildGraph({ entities: [place, npc], relations: [] })).length, 0);
  });
  it("fold conserva la lunghezza", () => {
    const text = "Città dell'Ålba è là";
    assert.equal(fold(text).length, text.normalize("NFC").length);
    assert.equal(fold(text), "citta dell'alba e la");
  });
});

describe("analisi completa", () => {
  it("ogni insight cita solo voci e archi esistenti; duplicati certi", () => {
    const a = entity("character", "Aldo");
    const b = entity("faction", "Mano Arancione");
    const c = entity("quest", "Torneo");
    const d = entity("quest", "Solitaria");
    const model = buildGraph({
      entities: [a, b, c, d],
      relations: [relation(a, b, "Membro"), relation(a, b, "membro"), relation(c, a, "ingaggio")],
    });
    const analysis = runAnalysis(toRequest(model, true));
    const duplicate = analysis.insights.find((insight) =>
      insight.id.startsWith("anomalies:duplicate")
    );
    assert.equal(duplicate?.certainty, "certain");
    const isolated = analysis.insights.find((insight) => insight.id === "isolated:quest");
    assert.equal(isolated?.certainty, "possible");
    assert.deepEqual(isolated?.nodeIds, [d.id]);
    for (const insight of analysis.insights) {
      for (const id of insight.nodeIds) assert.ok(model.nodeById.has(id), `${insight.id} → ${id}`);
      for (const id of insight.edgeIds) {
        assert.ok(model.edges.some((edge) => edge.id === id), `${insight.id} → arco ${id}`);
      }
    }
  });

  it("scala a 2000 voci e 6000 legami", () => {
    const nodes = Array.from({ length: 2000 }, (_, i) =>
      entity(i % 5 === 0 ? "faction" : "character", `Voce ${i}`, { id: `x${i}` })
    );
    const relations: Relation[] = [];
    let state = 7;
    const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 6000; i++) {
      const a = Math.floor(random() * 2000);
      const b = Math.floor(random() * 2000);
      if (a !== b) relations.push(relation(nodes[a], nodes[b], i % 3 ? "Alleato di" : ""));
    }
    const model = buildGraph({ entities: nodes, relations });
    const started = Date.now();
    const analysis = runAnalysis(toRequest(model, true));
    const elapsed = Date.now() - started;
    assert.equal(analysis.approximate, true);
    assert.ok(elapsed < 20000, `analisi in ${elapsed}ms`);
    console.log(`  2000 voci / ${relations.length} legami → analisi in ${elapsed}ms`);
  });
});
